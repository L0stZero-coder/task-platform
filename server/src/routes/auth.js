import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { authenticate } from '../middleware/auth.js';
import { logActivity } from '../utils/activity.js';
import { getRolePermissions } from '../utils/permissions.js';

const router = Router();

const loginSchema = z.object({
  username: z.string().trim().min(1).max(50),
  password: z.string().min(1).max(200),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
});

router.post('/login', async (req, res) => {
  const credentials = loginSchema.parse(req.body);
  const [rows] = await pool.execute(
    'SELECT id, name, username, password_hash, role, is_active FROM users WHERE username = ? LIMIT 1',
    [credentials.username],
  );
  const user = rows[0];

  if (!user || !user.is_active || !(await bcrypt.compare(credentials.password, user.password_hash))) {
    return res.status(401).json({ message: 'Invalid username or password.' });
  }

  const permissions = await getRolePermissions(user.role);
  const payload = { id: user.id, name: user.name, username: user.username, role: user.role };
  const token = jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  });

  await logActivity(user.id, 'auth.login');
  return res.json({ token, user: { ...payload, permissions } });
});

router.get('/me', authenticate, async (req, res) => {
  const [rows] = await pool.execute(
    'SELECT id, name, username, role FROM users WHERE id = ? AND is_active = TRUE LIMIT 1',
    [req.user.id],
  );
  if (!rows[0]) return res.status(401).json({ message: 'Account is no longer active.' });
  return res.json({ user: { ...rows[0], permissions: await getRolePermissions(rows[0].role) } });
});

router.post('/change-password', authenticate, async (req, res) => {
  const input = changePasswordSchema.parse(req.body);
  const [rows] = await pool.execute(
    'SELECT password_hash FROM users WHERE id = ? AND is_active = TRUE LIMIT 1',
    [req.user.id],
  );
  if (!rows[0] || !(await bcrypt.compare(input.currentPassword, rows[0].password_hash))) {
    return res.status(400).json({ message: 'Your current password is incorrect.' });
  }
  if (await bcrypt.compare(input.newPassword, rows[0].password_hash)) {
    return res.status(400).json({ message: 'Your new password must be different.' });
  }
  const passwordHash = await bcrypt.hash(input.newPassword, 12);
  await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, req.user.id]);
  await logActivity(req.user.id, 'auth.password_changed');
  return res.json({ message: 'Password changed successfully.' });
});

export default router;

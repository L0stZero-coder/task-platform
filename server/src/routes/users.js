import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { allowRoles } from '../middleware/auth.js';
import { logActivity } from '../utils/activity.js';

const router = Router();

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  username: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/),
  password: z.string().min(8).max(200),
  role: z.enum(['admin', 'manager', 'staff']).default('staff'),
});

router.get('/', allowRoles('admin', 'manager'), async (req, res) => {
  const [users] = await pool.execute(
    'SELECT id, name, username, role, is_active, created_at FROM users ORDER BY name ASC',
  );
  res.json({ users });
});

router.post('/', allowRoles('admin'), async (req, res) => {
  const input = createUserSchema.parse(req.body);
  const passwordHash = await bcrypt.hash(input.password, 12);

  try {
    const [result] = await pool.execute(
      'INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)',
      [input.name, input.username, passwordHash, input.role],
    );
    await logActivity(req.user.id, 'user.created', { userId: result.insertId, role: input.role });
    res.status(201).json({
      user: { id: result.insertId, name: input.name, username: input.username, role: input.role, is_active: 1 },
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'That username is already in use.' });
    }
    throw error;
  }
});

export default router;

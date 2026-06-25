import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { allowPermission } from '../middleware/auth.js';
import { logActivity } from '../utils/activity.js';
import { broadcastEvent } from '../utils/events.js';
import { recalculateTaskStatus } from '../utils/taskStatus.js';

const router = Router();
const roles = ['admin', 'manager', 'staff'];

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  username: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/),
  password: z.string().min(8).max(200),
  role: z.enum(roles).default('staff'),
});

const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  username: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/).optional(),
  role: z.enum(roles).optional(),
  isActive: z.boolean().optional(),
}).refine((input) => Object.keys(input).length > 0, { message: 'Provide at least one account change.' });

const resetPasswordSchema = z.object({
  password: z.string().min(8).max(200),
});

function userResponse(row) {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    role: row.role,
    is_active: Number(row.is_active),
    created_at: row.created_at,
  };
}

async function ensureAnotherAdmin(connection, target) {
  if (target.role !== 'admin' || !target.is_active) return;
  const [rows] = await connection.execute(
    "SELECT COUNT(*) AS total FROM users WHERE role = 'admin' AND is_active = TRUE",
  );
  if (Number(rows[0].total) <= 1) {
    const error = new Error('The final active administrator cannot be demoted or deactivated.');
    error.status = 400;
    throw error;
  }
}

router.get('/', allowPermission('team.view'), async (req, res) => {
  const [users] = await pool.execute(
    'SELECT id, name, username, role, is_active, created_at FROM users ORDER BY is_active DESC, name ASC',
  );
  res.json({ users: users.map(userResponse) });
});

router.get('/assignable', async (req, res) => {
  const roleClause = req.user.role === 'staff' ? "role = 'staff'" : "role IN ('manager', 'staff')";
  const [users] = await pool.execute(
    `SELECT id, name, role, is_active FROM users
     WHERE ${roleClause} AND is_active = TRUE ORDER BY name ASC`,
  );
  res.json({ users: users.map((user) => ({ ...user, is_active: Number(user.is_active) })) });
});

router.post('/', allowPermission('team.manage'), async (req, res) => {
  const input = createUserSchema.parse(req.body);
  if (req.user.role !== 'admin' && input.role === 'admin') {
    return res.status(403).json({ message: 'Only Admin can create Admin accounts.' });
  }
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

router.patch('/:id', allowPermission('team.manage'), async (req, res) => {
  const userId = z.coerce.number().int().positive().parse(req.params.id);
  const input = updateUserSchema.parse(req.body);
  const connection = await pool.getConnection();
  let assignmentsChanged = false;

  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      'SELECT id, name, username, role, is_active, created_at FROM users WHERE id = ? FOR UPDATE',
      [userId],
    );
    const target = rows[0];
    if (!target) {
      const error = new Error('User not found.');
      error.status = 404;
      throw error;
    }

    const nextRole = input.role ?? target.role;
    const nextActive = input.isActive ?? Boolean(target.is_active);
    if (req.user.role !== 'admin' && (target.role === 'admin' || nextRole === 'admin')) {
      const error = new Error('Only Admin can edit Admin accounts or assign the Admin role.');
      error.status = 403;
      throw error;
    }
    if (Number(userId) === Number(req.user.id) && !nextActive) {
      const error = new Error('You cannot deactivate your own account.');
      error.status = 400;
      throw error;
    }
    if (target.role === 'admin' && target.is_active && (nextRole !== 'admin' || !nextActive)) {
      await ensureAnotherAdmin(connection, target);
    }

    await connection.execute(
      'UPDATE users SET name = ?, username = ?, role = ?, is_active = ? WHERE id = ?',
      [input.name ?? target.name, input.username ?? target.username, nextRole, nextActive, userId],
    );
    if (!nextActive || nextRole !== 'staff') {
      const [leaderResult] = await connection.execute(
        'UPDATE tasks SET team_leader_user_id = NULL WHERE team_leader_user_id = ?',
        [userId],
      );
      if (leaderResult.affectedRows) assignmentsChanged = true;
    }
    if (!nextActive) {
      assignmentsChanged = true;
      const [affectedTasks] = await connection.execute(
        `SELECT ta.task_id AS taskId FROM task_assignees ta
         JOIN tasks t ON t.id = ta.task_id
         WHERE ta.user_id = ? AND t.status <> 'completed' AND t.recurring_schedule_id IS NOT NULL`,
        [userId],
      );
      await connection.execute(
        `DELETE ta FROM task_assignees ta
         JOIN tasks t ON t.id = ta.task_id
         WHERE ta.user_id = ? AND t.status <> 'completed'`,
        [userId],
      );
      await connection.execute(
        'DELETE FROM recurring_task_assignees WHERE user_id = ?',
        [userId],
      );
      await connection.execute(
        "UPDATE tasks SET assigned_user_id = NULL WHERE assigned_user_id = ? AND status <> 'completed'",
        [userId],
      );
      await connection.execute(
        'UPDATE recurring_task_schedules SET assigned_user_id = NULL WHERE assigned_user_id = ?',
        [userId],
      );
      for (const task of affectedTasks) await recalculateTaskStatus(connection, task.taskId);
    }
    await logActivity(req.user.id, 'user.updated', {
      userId,
      role: nextRole,
      isActive: nextActive,
    }, connection);
    await connection.commit();

    const [updatedRows] = await pool.execute(
      'SELECT id, name, username, role, is_active, created_at FROM users WHERE id = ?',
      [userId],
    );
    if (assignmentsChanged) {
      broadcastEvent('tasks.changed', { action: 'assignees_changed' });
      broadcastEvent('schedules.changed', { action: 'assignees_changed' });
    }
    return res.json({ user: userResponse(updatedRows[0]) });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'That username is already in use.' });
    }
    throw error;
  } finally {
    connection.release();
  }
});

router.patch('/:id/password', allowPermission('team.manage'), async (req, res) => {
  const userId = z.coerce.number().int().positive().parse(req.params.id);
  const { password } = resetPasswordSchema.parse(req.body);
  if (req.user.role !== 'admin') {
    const [targetRows] = await pool.execute('SELECT role FROM users WHERE id = ? LIMIT 1', [userId]);
    if (!targetRows[0]) return res.status(404).json({ message: 'User not found.' });
    if (targetRows[0].role === 'admin') return res.status(403).json({ message: 'Only Admin can reset Admin passwords.' });
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const [result] = await pool.execute(
    'UPDATE users SET password_hash = ? WHERE id = ?',
    [passwordHash, userId],
  );
  if (!result.affectedRows) return res.status(404).json({ message: 'User not found.' });
  await logActivity(req.user.id, 'user.password_reset', { userId });
  return res.json({ message: 'Password reset successfully.' });
});

export default router;

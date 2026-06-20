import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { allowRoles } from '../middleware/auth.js';
import { logActivity } from '../utils/activity.js';

const router = Router();
const statuses = ['todo', 'in_progress', 'waiting', 'completed'];

const taskSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(5000).optional().default(''),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  assignedUserId: z.coerce.number().int().positive().nullable().optional(),
  dueDate: z.string().datetime({ offset: true }).nullable().optional(),
});

const taskUpdateSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(5000).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  assignedUserId: z.coerce.number().int().positive().nullable().optional(),
  dueDate: z.string().datetime({ offset: true }).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'Provide at least one task change.',
});

const statusSchema = z.object({ status: z.enum(statuses) });
const noteSchema = z.object({ note: z.string().trim().min(1).max(2000) });

async function validateAssignee(assignedUserId) {
  if (!assignedUserId) return;
  const [rows] = await pool.execute(
    "SELECT id FROM users WHERE id = ? AND role = 'staff' AND is_active = TRUE LIMIT 1",
    [assignedUserId],
  );
  if (!rows[0]) {
    const error = new Error('Tasks can only be assigned to an active staff account.');
    error.status = 400;
    throw error;
  }
}

function taskQuery(whereClause = '') {
  return `
    SELECT t.id, t.title, t.description, t.priority, t.status,
      t.assigned_user_id AS assignedUserId, t.created_by AS createdBy,
      t.due_date AS dueDate, t.completed_at AS completedAt,
      t.created_at AS createdAt, t.updated_at AS updatedAt,
      u.name AS assigneeName, creator.name AS creatorName
    FROM tasks t
    LEFT JOIN users u ON u.id = t.assigned_user_id
    JOIN users creator ON creator.id = t.created_by
    ${whereClause}
    ORDER BY FIELD(t.priority, 'urgent', 'high', 'medium', 'low'), t.due_date IS NULL, t.due_date ASC, t.created_at DESC
  `;
}

router.get('/', async (req, res) => {
  const staffOnly = req.user.role === 'staff';
  const [tasks] = await pool.execute(
    taskQuery(staffOnly ? 'WHERE t.assigned_user_id = ?' : ''),
    staffOnly ? [req.user.id] : [],
  );
  res.json({ tasks });
});

router.post('/', allowRoles('admin', 'manager'), async (req, res) => {
  const input = taskSchema.parse(req.body);
  await validateAssignee(input.assignedUserId);
  const [result] = await pool.execute(
    `INSERT INTO tasks (title, description, priority, assigned_user_id, created_by, due_date)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [input.title, input.description || null, input.priority, input.assignedUserId || null, req.user.id, input.dueDate ? new Date(input.dueDate) : null],
  );
  await logActivity(req.user.id, 'task.created', { taskId: result.insertId });
  const [tasks] = await pool.execute(taskQuery('WHERE t.id = ?'), [result.insertId]);
  res.status(201).json({ task: tasks[0] });
});

router.patch('/:id', allowRoles('admin', 'manager'), async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const input = taskUpdateSchema.parse(req.body);
  if (Object.hasOwn(input, 'assignedUserId')) await validateAssignee(input.assignedUserId);

  const fields = [];
  const values = [];
  const mappings = {
    title: ['title', (value) => value],
    description: ['description', (value) => value || null],
    priority: ['priority', (value) => value],
    assignedUserId: ['assigned_user_id', (value) => value || null],
    dueDate: ['due_date', (value) => value ? new Date(value) : null],
  };
  for (const [key, value] of Object.entries(input)) {
    const [column, transform] = mappings[key];
    fields.push(`${column} = ?`);
    values.push(transform(value));
  }
  values.push(taskId);
  const [result] = await pool.execute(`UPDATE tasks SET ${fields.join(', ')} WHERE id = ?`, values);
  if (!result.affectedRows) return res.status(404).json({ message: 'Task not found.' });
  await logActivity(req.user.id, 'task.updated', { taskId, fields: Object.keys(input) });
  const [tasks] = await pool.execute(taskQuery('WHERE t.id = ?'), [taskId]);
  return res.json({ task: tasks[0] });
});

router.patch('/:id/status', async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const { status } = statusSchema.parse(req.body);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      'SELECT id, status, assigned_user_id AS assignedUserId FROM tasks WHERE id = ? FOR UPDATE',
      [taskId],
    );
    const task = rows[0];
    if (!task) {
      const error = new Error('Task not found.');
      error.status = 404;
      throw error;
    }
    if (req.user.role === 'staff' && Number(task.assignedUserId) !== Number(req.user.id)) {
      const error = new Error('You can only update tasks assigned to you.');
      error.status = 403;
      throw error;
    }

    await connection.execute(
      `UPDATE tasks SET status = ?, completed_at = CASE WHEN ? = 'completed' THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id = ?`,
      [status, status, taskId],
    );
    await connection.execute(
      'INSERT INTO task_history (task_id, old_status, new_status, changed_by) VALUES (?, ?, ?, ?)',
      [taskId, task.status, status, req.user.id],
    );
    await logActivity(req.user.id, 'task.status_changed', { taskId, from: task.status, to: status }, connection);
    await connection.commit();
    const [tasks] = await pool.execute(taskQuery('WHERE t.id = ?'), [taskId]);
    return res.json({ task: tasks[0] });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

router.post('/:id/notes', async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const { note } = noteSchema.parse(req.body);
  const [rows] = await pool.execute('SELECT assigned_user_id AS assignedUserId FROM tasks WHERE id = ?', [taskId]);
  if (!rows[0]) return res.status(404).json({ message: 'Task not found.' });
  if (req.user.role === 'staff' && Number(rows[0].assignedUserId) !== Number(req.user.id)) {
    return res.status(403).json({ message: 'You can only add notes to tasks assigned to you.' });
  }
  const [result] = await pool.execute(
    'INSERT INTO task_notes (task_id, user_id, note) VALUES (?, ?, ?)',
    [taskId, req.user.id, note],
  );
  await logActivity(req.user.id, 'task.note_added', { taskId, noteId: result.insertId });
  res.status(201).json({ note: { id: result.insertId, taskId, userId: req.user.id, note } });
});

router.delete('/:id', allowRoles('admin'), async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const [result] = await pool.execute('DELETE FROM tasks WHERE id = ?', [taskId]);
  if (!result.affectedRows) return res.status(404).json({ message: 'Task not found.' });
  await logActivity(req.user.id, 'task.deleted', { taskId });
  return res.status(204).send();
});

export default router;

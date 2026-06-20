import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { allowRoles } from '../middleware/auth.js';
import { logActivity } from '../utils/activity.js';
import { createNotification, notifyAssignment } from '../utils/notifications.js';

const router = Router();
const statuses = ['todo', 'in_progress', 'waiting', 'completed'];
const priorities = ['low', 'medium', 'high', 'urgent'];

const taskSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(5000).optional().default(''),
  priority: z.enum(priorities).default('medium'),
  assignedUserId: z.coerce.number().int().positive().nullable().optional(),
  dueDate: z.string().datetime({ offset: true }).nullable().optional(),
});

const taskUpdateSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(5000).optional(),
  priority: z.enum(priorities).optional(),
  assignedUserId: z.coerce.number().int().positive().nullable().optional(),
  dueDate: z.string().datetime({ offset: true }).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'Provide at least one task change.',
});

const listFiltersSchema = z.object({
  status: z.enum(statuses).optional(),
  priority: z.enum(priorities).optional(),
  assignedUserId: z.coerce.number().int().positive().optional(),
  overdue: z.enum(['true', 'false']).optional(),
  archived: z.enum(['exclude', 'only', 'include']).default('exclude'),
});

const statusSchema = z.object({ status: z.enum(statuses) });
const noteSchema = z.object({ note: z.string().trim().min(1).max(2000) });
const archiveSchema = z.object({ archived: z.boolean() });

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
      t.archived_at AS archivedAt, t.archived_by AS archivedBy,
      t.recurring_schedule_id AS recurringScheduleId, t.scheduled_for AS scheduledFor,
      t.created_at AS createdAt, t.updated_at AS updatedAt,
      u.name AS assigneeName, creator.name AS creatorName,
      archiver.name AS archiverName
    FROM tasks t
    LEFT JOIN users u ON u.id = t.assigned_user_id
    JOIN users creator ON creator.id = t.created_by
    LEFT JOIN users archiver ON archiver.id = t.archived_by
    ${whereClause}
    ORDER BY FIELD(t.priority, 'urgent', 'high', 'medium', 'low'), t.due_date IS NULL, t.due_date ASC, t.created_at DESC
  `;
}

function assertTaskAccess(task, user) {
  if (!task) {
    const error = new Error('Task not found.');
    error.status = 404;
    throw error;
  }
  if (user.role === 'staff' && (Number(task.assignedUserId) !== Number(user.id) || task.archivedAt)) {
    const error = new Error('You can only access active tasks assigned to you.');
    error.status = 403;
    throw error;
  }
}

router.get('/', async (req, res) => {
  const filters = listFiltersSchema.parse(req.query);
  const clauses = [];
  const values = [];

  if (req.user.role === 'staff') {
    clauses.push('t.assigned_user_id = ?', 't.archived_at IS NULL');
    values.push(req.user.id);
  } else if (filters.archived === 'only') {
    clauses.push('t.archived_at IS NOT NULL');
  } else if (filters.archived === 'exclude') {
    clauses.push('t.archived_at IS NULL');
  }
  if (filters.status) { clauses.push('t.status = ?'); values.push(filters.status); }
  if (filters.priority) { clauses.push('t.priority = ?'); values.push(filters.priority); }
  if (filters.assignedUserId && req.user.role !== 'staff') {
    clauses.push('t.assigned_user_id = ?'); values.push(filters.assignedUserId);
  }
  if (filters.overdue === 'true') clauses.push("t.due_date < NOW() AND t.status <> 'completed'");

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const [tasks] = await pool.execute(taskQuery(where), values);
  res.json({ tasks });
});

router.get('/:id', async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const [tasks] = await pool.execute(taskQuery('WHERE t.id = ?'), [taskId]);
  const task = tasks[0];
  assertTaskAccess(task, req.user);

  const [notes] = await pool.execute(
    `SELECT n.id, n.task_id AS taskId, n.user_id AS userId, n.note,
      n.created_at AS createdAt, u.name AS userName, u.role AS userRole
     FROM task_notes n JOIN users u ON u.id = n.user_id
     WHERE n.task_id = ? ORDER BY n.created_at DESC`,
    [taskId],
  );
  const [history] = await pool.execute(
    `SELECT h.id, h.old_status AS oldStatus, h.new_status AS newStatus,
      h.changed_by AS changedBy, h.changed_at AS changedAt, u.name AS changedByName
     FROM task_history h JOIN users u ON u.id = h.changed_by
     WHERE h.task_id = ? ORDER BY h.changed_at DESC`,
    [taskId],
  );
  const [activity] = await pool.execute(
    `SELECT a.id, a.action, a.details, a.created_at AS createdAt,
      a.user_id AS userId, u.name AS userName
     FROM activity_logs a LEFT JOIN users u ON u.id = a.user_id
     WHERE CAST(JSON_UNQUOTE(JSON_EXTRACT(a.details, '$.taskId')) AS UNSIGNED) = ?
     ORDER BY a.created_at DESC`,
    [taskId],
  );
  res.json({ task, notes, history, activity });
});

router.post('/', allowRoles('admin', 'manager'), async (req, res) => {
  const input = taskSchema.parse(req.body);
  await validateAssignee(input.assignedUserId);
  const connection = await pool.getConnection();
  let taskId;
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute(
      `INSERT INTO tasks (title, description, priority, assigned_user_id, created_by, due_date)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.title, input.description || null, input.priority, input.assignedUserId || null, req.user.id, input.dueDate ? new Date(input.dueDate) : null],
    );
    taskId = result.insertId;
    await notifyAssignment({ id: taskId, title: input.title, assignedUserId: input.assignedUserId }, connection);
    await logActivity(req.user.id, 'task.created', { taskId }, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  const [tasks] = await pool.execute(taskQuery('WHERE t.id = ?'), [taskId]);
  return res.status(201).json({ task: tasks[0] });
});

router.patch('/:id', allowRoles('admin', 'manager'), async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const input = taskUpdateSchema.parse(req.body);
  if (Object.hasOwn(input, 'assignedUserId')) await validateAssignee(input.assignedUserId);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existingRows] = await connection.execute(
      'SELECT id, title, assigned_user_id AS assignedUserId, archived_at AS archivedAt FROM tasks WHERE id = ? FOR UPDATE',
      [taskId],
    );
    const existing = existingRows[0];
    if (!existing) {
      const error = new Error('Task not found.');
      error.status = 404;
      throw error;
    }
    if (existing.archivedAt) {
      const error = new Error('Restore the task before editing it.');
      error.status = 400;
      throw error;
    }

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
    await connection.execute(`UPDATE tasks SET ${fields.join(', ')} WHERE id = ?`, values);
    if (Object.hasOwn(input, 'assignedUserId') && Number(input.assignedUserId) !== Number(existing.assignedUserId)) {
      await notifyAssignment({ id: taskId, title: input.title || existing.title, assignedUserId: input.assignedUserId }, connection);
    }
    if (Object.hasOwn(input, 'dueDate') || Object.hasOwn(input, 'assignedUserId')) {
      await connection.execute(
        `UPDATE notifications SET read_at = COALESCE(read_at, NOW())
         WHERE task_id = ? AND type IN ('task_due_soon', 'task_overdue')`,
        [taskId],
      );
    }
    await logActivity(req.user.id, 'task.updated', { taskId, fields: Object.keys(input) }, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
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
      `SELECT id, title, status, assigned_user_id AS assignedUserId,
        created_by AS createdBy, archived_at AS archivedAt FROM tasks WHERE id = ? FOR UPDATE`,
      [taskId],
    );
    const task = rows[0];
    assertTaskAccess(task, req.user);
    if (task.archivedAt) {
      const error = new Error('Restore the task before changing its status.');
      error.status = 400;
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
    if (status === 'completed') {
      await connection.execute(
        `UPDATE notifications SET read_at = COALESCE(read_at, NOW())
         WHERE task_id = ? AND type IN ('task_due_soon', 'task_overdue')`,
        [taskId],
      );
      if (Number(task.createdBy) !== Number(req.user.id)) {
        await createNotification({
          userId: task.createdBy,
          type: 'task_completed',
          title: 'Task completed',
          message: task.title,
          taskId,
        }, connection);
      }
    }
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

router.patch('/:id/archive', allowRoles('admin'), async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const { archived } = archiveSchema.parse(req.body);
  const [result] = await pool.execute(
    'UPDATE tasks SET archived_at = ?, archived_by = ? WHERE id = ?',
    [archived ? new Date() : null, archived ? req.user.id : null, taskId],
  );
  if (!result.affectedRows) return res.status(404).json({ message: 'Task not found.' });
  await logActivity(req.user.id, archived ? 'task.archived' : 'task.restored', { taskId });
  const [tasks] = await pool.execute(taskQuery('WHERE t.id = ?'), [taskId]);
  return res.json({ task: tasks[0] });
});

router.post('/:id/notes', async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const { note } = noteSchema.parse(req.body);
  const connection = await pool.getConnection();
  let noteId;
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT title, assigned_user_id AS assignedUserId, created_by AS createdBy,
        archived_at AS archivedAt FROM tasks WHERE id = ? FOR UPDATE`,
      [taskId],
    );
    const task = rows[0];
    assertTaskAccess(task, req.user);
    if (task.archivedAt) {
      const error = new Error('Restore the task before adding notes.');
      error.status = 400;
      throw error;
    }

    const [result] = await connection.execute(
      'INSERT INTO task_notes (task_id, user_id, note) VALUES (?, ?, ?)',
      [taskId, req.user.id, note],
    );
    noteId = result.insertId;
    await logActivity(req.user.id, 'task.note_added', { taskId, noteId }, connection);
    const recipientId = Number(req.user.id) === Number(task.assignedUserId) ? task.createdBy : task.assignedUserId;
    if (recipientId && Number(recipientId) !== Number(req.user.id)) {
      await createNotification({
        userId: recipientId,
        type: 'task_note_added',
        title: 'New task note',
        message: task.title,
        taskId,
      }, connection);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return res.status(201).json({
    note: {
      id: noteId,
      taskId,
      userId: req.user.id,
      note,
      userName: req.user.name,
      userRole: req.user.role,
      createdAt: new Date().toISOString(),
    },
  });
});

router.delete('/:id', allowRoles('admin'), async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const [result] = await pool.execute('DELETE FROM tasks WHERE id = ?', [taskId]);
  if (!result.affectedRows) return res.status(404).json({ message: 'Task not found.' });
  await logActivity(req.user.id, 'task.deleted', { taskId });
  return res.status(204).send();
});

export default router;

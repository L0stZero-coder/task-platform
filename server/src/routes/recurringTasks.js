import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { allowPermission, allowRoles } from '../middleware/auth.js';
import { processAutomation } from '../services/automation.js';
import { logActivity } from '../utils/activity.js';
import { broadcastEvent } from '../utils/events.js';

const router = Router();
const priorities = ['low', 'medium', 'high', 'urgent'];

router.use(allowPermission('recurring.manage'));

const scheduleSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(5000).optional().default(''),
  priority: z.enum(priorities).default('medium'),
  assignedUserIds: z.array(z.coerce.number().int().positive()).max(50).default([]),
  frequency: z.enum(['daily', 'weekly']),
  dueAfterHours: z.coerce.number().int().min(1).max(720).default(8),
  nextRunAt: z.string().datetime({ offset: true }),
});

const scheduleUpdateSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(5000).optional(),
  priority: z.enum(priorities).optional(),
  assignedUserIds: z.array(z.coerce.number().int().positive()).max(50).optional(),
  frequency: z.enum(['daily', 'weekly']).optional(),
  dueAfterHours: z.coerce.number().int().min(1).max(720).optional(),
  nextRunAt: z.string().datetime({ offset: true }).optional(),
  isActive: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'Provide at least one schedule change.',
});

async function validateAssignees(assignedUserIds, actor) {
  const uniqueIds = [...new Set(assignedUserIds || [])];
  if (!uniqueIds.length) return uniqueIds;
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const [rows] = await pool.execute(
    `SELECT id, role, is_active AS isActive FROM users WHERE id IN (${placeholders})`,
    uniqueIds,
  );
  const eligibleIds = rows
    .filter((user) => user.isActive && (['manager', 'staff'].includes(user.role)
      || (actor.role === 'admin' && user.role === 'admin' && Number(user.id) === Number(actor.id))))
    .map((user) => Number(user.id));
  if (eligibleIds.length !== uniqueIds.length) {
    const error = new Error('Recurring tasks can be assigned to active Managers, Staff, or your own Admin account.');
    error.status = 400;
    throw error;
  }
  return uniqueIds;
}

async function setScheduleAssignees(connection, scheduleId, userIds, assignedBy) {
  await connection.execute('DELETE FROM recurring_task_assignees WHERE schedule_id = ?', [scheduleId]);
  if (userIds.length) {
    const placeholders = userIds.map(() => '(?, ?, ?)').join(', ');
    const values = userIds.flatMap((userId) => [scheduleId, userId, assignedBy]);
    await connection.execute(
      `INSERT INTO recurring_task_assignees (schedule_id, user_id, assigned_by) VALUES ${placeholders}`,
      values,
    );
  }
  await connection.execute(
    'UPDATE recurring_task_schedules SET assigned_user_id = ? WHERE id = ?',
    [userIds[0] || null, scheduleId],
  );
}

function scheduleQuery(where = '') {
  return `SELECT s.id, s.title, s.description, s.priority,
    COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT(
      'id', assigned.id, 'name', assigned.name, 'isActive', assigned.is_active
    )) FROM recurring_task_assignees rta
      JOIN users assigned ON assigned.id = rta.user_id
      WHERE rta.schedule_id = s.id), JSON_ARRAY()) AS assignees,
    s.created_by AS createdBy, creator.name AS creatorName,
    s.frequency, s.due_after_hours AS dueAfterHours,
    s.next_run_at AS nextRunAt, s.last_run_at AS lastRunAt,
    s.is_active AS isActive, s.created_at AS createdAt, s.updated_at AS updatedAt,
    (SELECT COUNT(*) FROM tasks t WHERE t.recurring_schedule_id = s.id) AS generatedTasks
   FROM recurring_task_schedules s
   JOIN users creator ON creator.id = s.created_by
   ${where}
   ORDER BY s.is_active DESC, s.next_run_at ASC`;
}

function normalize(schedule) {
  let assignees = schedule.assignees || [];
  if (typeof assignees === 'string') assignees = JSON.parse(assignees);
  assignees = assignees.map((assignee) => ({ id: Number(assignee.id), name: assignee.name, isActive: Boolean(assignee.isActive) }));
  return {
    ...schedule,
    assignees,
    assignedUserIds: assignees.map((assignee) => assignee.id),
    assignedUserId: assignees[0]?.id || null,
    assigneeName: assignees.map((assignee) => assignee.name).join(', ') || null,
    isActive: Boolean(schedule.isActive),
    generatedTasks: Number(schedule.generatedTasks),
  };
}

router.get('/', async (req, res) => {
  const [rows] = await pool.execute(scheduleQuery());
  res.json({ schedules: rows.map(normalize) });
});

router.post('/run', async (req, res) => {
  const result = await processAutomation();
  await logActivity(req.user.id, 'automation.run_requested', result);
  res.json(result);
});

router.post('/', async (req, res) => {
  const input = scheduleSchema.parse(req.body);
  const assignedUserIds = await validateAssignees(input.assignedUserIds, req.user);
  const connection = await pool.getConnection();
  let scheduleId;
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute(
      `INSERT INTO recurring_task_schedules
        (title, description, priority, assigned_user_id, created_by, frequency, due_after_hours, next_run_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.title, input.description || null, input.priority, assignedUserIds[0] || null,
        req.user.id, input.frequency, input.dueAfterHours, new Date(input.nextRunAt)],
    );
    scheduleId = result.insertId;
    await setScheduleAssignees(connection, scheduleId, assignedUserIds, req.user.id);
    await logActivity(req.user.id, 'recurring_task.created', { scheduleId }, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  broadcastEvent('schedules.changed', { scheduleId, action: 'created' });
  try {
    await processAutomation();
  } catch (error) {
    console.error('New recurring schedule could not run immediately:', error);
  }
  const [rows] = await pool.execute(scheduleQuery('WHERE s.id = ?'), [scheduleId]);
  res.status(201).json({ schedule: normalize(rows[0]) });
});

router.patch('/:id', async (req, res) => {
  const scheduleId = z.coerce.number().int().positive().parse(req.params.id);
  const input = scheduleUpdateSchema.parse(req.body);
  const assignedUserIds = Object.hasOwn(input, 'assignedUserIds')
    ? await validateAssignees(input.assignedUserIds, req.user)
    : null;

  const mappings = {
    title: ['title', (value) => value],
    description: ['description', (value) => value || null],
    priority: ['priority', (value) => value],
    frequency: ['frequency', (value) => value],
    dueAfterHours: ['due_after_hours', (value) => value],
    nextRunAt: ['next_run_at', (value) => new Date(value)],
    isActive: ['is_active', (value) => value],
  };
  const fields = [];
  const values = [];
  for (const [key, value] of Object.entries(input)) {
    if (key === 'assignedUserIds') continue;
    const [column, transform] = mappings[key];
    fields.push(`${column} = ?`);
    values.push(transform(value));
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existing] = await connection.execute(
      'SELECT id FROM recurring_task_schedules WHERE id = ? FOR UPDATE',
      [scheduleId],
    );
    if (!existing[0]) {
      const error = new Error('Recurring schedule not found.');
      error.status = 404;
      throw error;
    }
    if (fields.length) {
      values.push(scheduleId);
      await connection.execute(`UPDATE recurring_task_schedules SET ${fields.join(', ')} WHERE id = ?`, values);
    }
    if (assignedUserIds) await setScheduleAssignees(connection, scheduleId, assignedUserIds, req.user.id);
    await logActivity(req.user.id, 'recurring_task.updated', { scheduleId, fields: Object.keys(input) }, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  broadcastEvent('schedules.changed', { scheduleId, action: 'updated' });
  if (input.isActive !== false) {
    try {
      await processAutomation();
    } catch (error) {
      console.error('Updated recurring schedule could not run immediately:', error);
    }
  }
  const [rows] = await pool.execute(scheduleQuery('WHERE s.id = ?'), [scheduleId]);
  return res.json({ schedule: normalize(rows[0]) });
});

router.delete('/:id', allowRoles('admin'), async (req, res) => {
  const scheduleId = z.coerce.number().int().positive().parse(req.params.id);
  const [result] = await pool.execute('DELETE FROM recurring_task_schedules WHERE id = ?', [scheduleId]);
  if (!result.affectedRows) return res.status(404).json({ message: 'Recurring schedule not found.' });
  await logActivity(req.user.id, 'recurring_task.deleted', { scheduleId });
  broadcastEvent('schedules.changed', { scheduleId, action: 'deleted' });
  return res.status(204).send();
});

export default router;

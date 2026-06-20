import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { allowRoles } from '../middleware/auth.js';
import { processAutomation } from '../services/automation.js';
import { logActivity } from '../utils/activity.js';

const router = Router();
const priorities = ['low', 'medium', 'high', 'urgent'];

router.use(allowRoles('admin', 'manager'));

const scheduleSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(5000).optional().default(''),
  priority: z.enum(priorities).default('medium'),
  assignedUserId: z.coerce.number().int().positive().nullable().optional(),
  frequency: z.enum(['daily', 'weekly']),
  dueAfterHours: z.coerce.number().int().min(1).max(720).default(8),
  nextRunAt: z.string().datetime({ offset: true }),
});

const scheduleUpdateSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(5000).optional(),
  priority: z.enum(priorities).optional(),
  assignedUserId: z.coerce.number().int().positive().nullable().optional(),
  frequency: z.enum(['daily', 'weekly']).optional(),
  dueAfterHours: z.coerce.number().int().min(1).max(720).optional(),
  nextRunAt: z.string().datetime({ offset: true }).optional(),
  isActive: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'Provide at least one schedule change.',
});

async function validateAssignee(assignedUserId) {
  if (!assignedUserId) return;
  const [rows] = await pool.execute(
    "SELECT id FROM users WHERE id = ? AND role = 'staff' AND is_active = TRUE LIMIT 1",
    [assignedUserId],
  );
  if (!rows[0]) {
    const error = new Error('Recurring tasks can only be assigned to active staff.');
    error.status = 400;
    throw error;
  }
}

function scheduleQuery(where = '') {
  return `SELECT s.id, s.title, s.description, s.priority,
    s.assigned_user_id AS assignedUserId, assignee.name AS assigneeName,
    s.created_by AS createdBy, creator.name AS creatorName,
    s.frequency, s.due_after_hours AS dueAfterHours,
    s.next_run_at AS nextRunAt, s.last_run_at AS lastRunAt,
    s.is_active AS isActive, s.created_at AS createdAt, s.updated_at AS updatedAt,
    COUNT(t.id) AS generatedTasks
   FROM recurring_task_schedules s
   LEFT JOIN users assignee ON assignee.id = s.assigned_user_id
   JOIN users creator ON creator.id = s.created_by
   LEFT JOIN tasks t ON t.recurring_schedule_id = s.id
   ${where}
   GROUP BY s.id, s.title, s.description, s.priority, s.assigned_user_id, assignee.name,
    s.created_by, creator.name, s.frequency, s.due_after_hours, s.next_run_at,
    s.last_run_at, s.is_active, s.created_at, s.updated_at
   ORDER BY s.is_active DESC, s.next_run_at ASC`;
}

function normalize(schedule) {
  return { ...schedule, isActive: Boolean(schedule.isActive), generatedTasks: Number(schedule.generatedTasks) };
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
  await validateAssignee(input.assignedUserId);
  const [result] = await pool.execute(
    `INSERT INTO recurring_task_schedules
      (title, description, priority, assigned_user_id, created_by, frequency, due_after_hours, next_run_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [input.title, input.description || null, input.priority, input.assignedUserId || null,
      req.user.id, input.frequency, input.dueAfterHours, new Date(input.nextRunAt)],
  );
  await logActivity(req.user.id, 'recurring_task.created', { scheduleId: result.insertId });
  try {
    await processAutomation();
  } catch (error) {
    console.error('New recurring schedule could not run immediately:', error);
  }
  const [rows] = await pool.execute(scheduleQuery('WHERE s.id = ?'), [result.insertId]);
  res.status(201).json({ schedule: normalize(rows[0]) });
});

router.patch('/:id', async (req, res) => {
  const scheduleId = z.coerce.number().int().positive().parse(req.params.id);
  const input = scheduleUpdateSchema.parse(req.body);
  if (Object.hasOwn(input, 'assignedUserId')) await validateAssignee(input.assignedUserId);

  const mappings = {
    title: ['title', (value) => value],
    description: ['description', (value) => value || null],
    priority: ['priority', (value) => value],
    assignedUserId: ['assigned_user_id', (value) => value || null],
    frequency: ['frequency', (value) => value],
    dueAfterHours: ['due_after_hours', (value) => value],
    nextRunAt: ['next_run_at', (value) => new Date(value)],
    isActive: ['is_active', (value) => value],
  };
  const fields = [];
  const values = [];
  for (const [key, value] of Object.entries(input)) {
    const [column, transform] = mappings[key];
    fields.push(`${column} = ?`);
    values.push(transform(value));
  }
  values.push(scheduleId);
  const [result] = await pool.execute(`UPDATE recurring_task_schedules SET ${fields.join(', ')} WHERE id = ?`, values);
  if (!result.affectedRows) {
    const [existing] = await pool.execute('SELECT id FROM recurring_task_schedules WHERE id = ?', [scheduleId]);
    if (!existing[0]) return res.status(404).json({ message: 'Recurring schedule not found.' });
  }
  await logActivity(req.user.id, 'recurring_task.updated', { scheduleId, fields: Object.keys(input) });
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
  return res.status(204).send();
});

export default router;

import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { allowRoles } from '../middleware/auth.js';
import { logActivity } from '../utils/activity.js';

const router = Router();
const reportTypes = ['daily', 'weekly', 'staff', 'overdue'];

router.use(allowRoles('admin', 'manager'));

const querySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  assignedUserId: z.coerce.number().int().positive().optional(),
  status: z.enum(['todo', 'in_progress', 'waiting', 'completed']).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  includeArchived: z.enum(['true', 'false']).default('true'),
});

function londonToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.REPORT_TIMEZONE || 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function shiftDate(dateString, days) {
  const date = new Date(`${dateString}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function defaultRange(type) {
  const to = londonToday();
  const days = type === 'daily' ? 0 : type === 'weekly' ? 6 : type === 'staff' ? 29 : 89;
  return { from: shiftDate(to, -days), to };
}

function buildFilters(type, rawQuery) {
  const input = querySchema.parse(rawQuery);
  const defaults = defaultRange(type);
  const from = input.from || defaults.from;
  const to = input.to || defaults.to;
  if (from > to) {
    const error = new Error('The report start date must be before the end date.');
    error.status = 400;
    throw error;
  }

  const clauses = [];
  const values = [];
  const dateColumn = type === 'overdue' ? 't.due_date' : 't.created_at';
  clauses.push(`${dateColumn} >= ?`, `${dateColumn} < DATE_ADD(?, INTERVAL 1 DAY)`);
  values.push(`${from} 00:00:00`, `${to} 00:00:00`);

  if (type === 'overdue') clauses.push("t.due_date < NOW()", "t.status <> 'completed'");
  if (input.includeArchived === 'false') clauses.push('t.archived_at IS NULL');
  if (input.assignedUserId) {
    clauses.push('EXISTS (SELECT 1 FROM task_assignees report_ta WHERE report_ta.task_id = t.id AND report_ta.user_id = ?)');
    values.push(input.assignedUserId);
  }
  if (input.status) { clauses.push('t.status = ?'); values.push(input.status); }
  if (input.priority) { clauses.push('t.priority = ?'); values.push(input.priority); }

  return {
    where: clauses.join(' AND '),
    values,
    filters: {
      from,
      to,
      assignedUserId: input.assignedUserId || null,
      status: input.status || null,
      priority: input.priority || null,
      includeArchived: input.includeArchived === 'true',
    },
  };
}

function number(value) {
  return Number(value || 0);
}

async function getReport(type, rawQuery) {
  const { where, values, filters } = buildFilters(type, rawQuery);
  const [summaryRows] = await pool.execute(
    `SELECT COUNT(*) AS total,
      SUM(t.status = 'completed') AS completed,
      SUM(t.status <> 'completed') AS openTasks,
      SUM(t.status <> 'completed' AND t.due_date < NOW()) AS overdue,
      SUM(t.archived_at IS NOT NULL) AS archived,
      ROUND(AVG(CASE WHEN t.completed_at IS NOT NULL
        THEN TIMESTAMPDIFF(MINUTE, t.created_at, t.completed_at) / 60 END), 1) AS avgCompletionHours
     FROM tasks t WHERE ${where}`,
    values,
  );
  const row = summaryRows[0];
  const total = number(row.total);
  const completed = number(row.completed);
  const summary = {
    total,
    completed,
    open: number(row.openTasks),
    overdue: number(row.overdue),
    archived: number(row.archived),
    completionRate: total ? Math.round((completed / total) * 1000) / 10 : 0,
    avgCompletionHours: row.avgCompletionHours === null ? null : number(row.avgCompletionHours),
  };

  const [statusRows] = await pool.execute(
    `SELECT t.status AS label, COUNT(*) AS total FROM tasks t
     WHERE ${where} GROUP BY t.status ORDER BY FIELD(t.status, 'todo', 'in_progress', 'waiting', 'completed')`,
    values,
  );
  const [priorityRows] = await pool.execute(
    `SELECT t.priority AS label, COUNT(*) AS total FROM tasks t
     WHERE ${where} GROUP BY t.priority ORDER BY FIELD(t.priority, 'urgent', 'high', 'medium', 'low')`,
    values,
  );
  const trendColumn = type === 'overdue' ? 't.due_date' : 't.created_at';
  const [trendRows] = await pool.execute(
    `SELECT DATE(${trendColumn}) AS day, COUNT(*) AS total,
      SUM(t.status = 'completed') AS completed,
      SUM(t.status <> 'completed' AND t.due_date < NOW()) AS overdue
     FROM tasks t WHERE ${where} GROUP BY DATE(${trendColumn}) ORDER BY day ASC`,
    values,
  );
  const [taskRows] = await pool.execute(
    `SELECT t.id, t.title, t.description, t.priority, t.status,
      COALESCE((SELECT GROUP_CONCAT(assigned.name ORDER BY assigned.name SEPARATOR ', ')
        FROM task_assignees ta JOIN users assigned ON assigned.id = ta.user_id
        WHERE ta.task_id = t.id), 'Unassigned') AS assigneeName,
      creator.name AS creatorName, t.created_at AS createdAt, t.due_date AS dueDate,
      t.completed_at AS completedAt, t.archived_at AS archivedAt,
      ROUND(CASE WHEN t.completed_at IS NOT NULL
        THEN TIMESTAMPDIFF(MINUTE, t.created_at, t.completed_at) / 60 END, 1) AS completionHours,
      (t.status <> 'completed' AND t.due_date < NOW()) AS isOverdue
     FROM tasks t
     JOIN users creator ON creator.id = t.created_by
     WHERE ${where}
     ORDER BY t.due_date IS NULL, t.due_date ASC, FIELD(t.priority, 'urgent', 'high', 'medium', 'low')`,
    values,
  );
  const [staffRows] = await pool.execute(
    `SELECT u.id AS userId, u.name AS userName, u.is_active AS isActive,
      COUNT(filtered.id) AS assignedTasks,
      SUM(filtered.status <> 'completed') AS openTasks,
      SUM(filtered.status = 'completed') AS completedTasks,
      SUM(filtered.status <> 'completed' AND filtered.due_date < NOW()) AS overdueTasks,
      ROUND(AVG(CASE WHEN filtered.completed_at IS NOT NULL
        THEN TIMESTAMPDIFF(MINUTE, filtered.created_at, filtered.completed_at) / 60 END), 1) AS avgCompletionHours
     FROM users u
     LEFT JOIN task_assignees ta ON ta.user_id = u.id
     LEFT JOIN (SELECT t.* FROM tasks t WHERE ${where}) filtered ON filtered.id = ta.task_id
     WHERE u.role = 'staff'
     GROUP BY u.id, u.name, u.is_active
     ORDER BY completedTasks DESC, overdueTasks ASC, u.name ASC`,
    values,
  );

  return {
    meta: { type, generatedAt: new Date().toISOString(), filters },
    summary,
    statusBreakdown: statusRows.map((item) => ({ label: item.label, total: number(item.total) })),
    priorityBreakdown: priorityRows.map((item) => ({ label: item.label, total: number(item.total) })),
    trend: trendRows.map((item) => ({ day: item.day, total: number(item.total), completed: number(item.completed), overdue: number(item.overdue) })),
    tasks: taskRows.map((task) => ({ ...task, completionHours: task.completionHours === null ? null : number(task.completionHours), isOverdue: Boolean(task.isOverdue) })),
    staffPerformance: staffRows.map((staff) => ({
      ...staff,
      isActive: Boolean(staff.isActive),
      assignedTasks: number(staff.assignedTasks),
      openTasks: number(staff.openTasks),
      completedTasks: number(staff.completedTasks),
      overdueTasks: number(staff.overdueTasks),
      avgCompletionHours: staff.avgCompletionHours === null ? null : number(staff.avgCompletionHours),
    })),
  };
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replaceAll('"', '""')}"`;
  return text;
}

function csvDate(value) {
  return value ? new Date(value).toISOString() : '';
}

function reportCsv(report) {
  const headers = [
    'Task ID', 'Title', 'Description', 'Priority', 'Status', 'Assignees', 'Created By',
    'Created At', 'Due Date', 'Completed At', 'Completion Hours', 'Overdue', 'Archived', 'Archived At',
  ];
  const rows = report.tasks.map((task) => [
    task.id,
    task.title,
    task.description,
    task.priority,
    task.status,
    task.assigneeName || 'Unassigned',
    task.creatorName,
    csvDate(task.createdAt),
    csvDate(task.dueDate),
    csvDate(task.completedAt),
    task.completionHours,
    task.isOverdue ? 'Yes' : 'No',
    task.archivedAt ? 'Yes' : 'No',
    csvDate(task.archivedAt),
  ]);
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

router.get('/export.csv', async (req, res) => {
  const type = z.enum(reportTypes).parse(req.query.type || 'daily');
  const report = await getReport(type, req.query);
  const { from, to } = report.meta.filters;
  const filename = `wye-${type}-report-${from}-to-${to}.csv`;
  await logActivity(req.user.id, 'report.csv_exported', { type, from, to, rows: report.tasks.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.send(reportCsv(report));
});

router.get('/:type', async (req, res) => {
  const type = z.enum(reportTypes).parse(req.params.type);
  return res.json(await getReport(type, req.query));
});

export default router;

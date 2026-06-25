import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { allowPermission } from '../middleware/auth.js';
import { logActivity } from '../utils/activity.js';

const router = Router();
const reportTypes = ['daily', 'weekly', 'staff', 'overdue'];

router.use(allowPermission('reports.view'));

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
  clauses.push("t.approval_status = 'approved'");
  const assignedUserId = input.assignedUserId ? Number(input.assignedUserId) : null;
  const statusExpression = assignedUserId
    ? `CASE WHEN t.recurring_schedule_id IS NOT NULL THEN
        (SELECT report_status.status FROM task_assignees report_status WHERE report_status.task_id = t.id AND report_status.user_id = ${assignedUserId} LIMIT 1)
       ELSE t.status END`
    : 't.status';
  const completedAtExpression = assignedUserId
    ? `CASE WHEN t.recurring_schedule_id IS NOT NULL THEN
        (SELECT report_status.completed_at FROM task_assignees report_status WHERE report_status.task_id = t.id AND report_status.user_id = ${assignedUserId} LIMIT 1)
       ELSE t.completed_at END`
    : 't.completed_at';
  const dateColumn = type === 'overdue' ? 't.due_date' : 't.created_at';
  clauses.push(`${dateColumn} >= ?`, `${dateColumn} < DATE_ADD(?, INTERVAL 1 DAY)`);
  values.push(`${from} 00:00:00`, `${to} 00:00:00`);

  if (type === 'overdue') clauses.push('t.due_date < NOW()', `${statusExpression} <> 'completed'`);
  if (input.includeArchived === 'false') clauses.push('t.archived_at IS NULL');
  if (input.assignedUserId) {
    clauses.push('EXISTS (SELECT 1 FROM task_assignees report_ta WHERE report_ta.task_id = t.id AND report_ta.user_id = ?)');
    values.push(input.assignedUserId);
  }
  if (input.status) { clauses.push(`${statusExpression} = ?`); values.push(input.status); }
  if (input.priority) { clauses.push('t.priority = ?'); values.push(input.priority); }

  return {
    where: clauses.join(' AND '),
    values,
    statusExpression,
    completedAtExpression,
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
  const { where, values, filters, statusExpression, completedAtExpression } = buildFilters(type, rawQuery);
  const [summaryRows] = await pool.execute(
    `SELECT COUNT(*) AS total,
      SUM(${statusExpression} = 'completed') AS completed,
      SUM(${statusExpression} <> 'completed') AS openTasks,
      SUM(${statusExpression} <> 'completed' AND t.due_date < NOW()) AS overdue,
      SUM(t.archived_at IS NOT NULL) AS archived,
      ROUND(AVG(CASE WHEN ${completedAtExpression} IS NOT NULL
        THEN TIMESTAMPDIFF(MINUTE, t.created_at, ${completedAtExpression}) / 60 END), 1) AS avgCompletionHours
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
    `SELECT status_data.label, COUNT(*) AS total
     FROM (SELECT ${statusExpression} AS label FROM tasks t WHERE ${where}) status_data
     GROUP BY status_data.label
     ORDER BY FIELD(status_data.label, 'todo', 'in_progress', 'waiting', 'completed')`,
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
      SUM(${statusExpression} = 'completed') AS completed,
      SUM(${statusExpression} <> 'completed' AND t.due_date < NOW()) AS overdue
     FROM tasks t WHERE ${where} GROUP BY DATE(${trendColumn}) ORDER BY day ASC`,
    values,
  );
  const [taskRows] = await pool.execute(
    `SELECT t.id, t.title, t.description, t.priority, ${statusExpression} AS status,
      COALESCE((SELECT GROUP_CONCAT(assigned.name ORDER BY assigned.name SEPARATOR ', ')
        FROM task_assignees ta JOIN users assigned ON assigned.id = ta.user_id
        WHERE ta.task_id = t.id), 'Unassigned') AS assigneeName,
      creator.name AS creatorName, t.created_at AS createdAt, t.due_date AS dueDate,
      approver.name AS approvedByName, t.approved_at AS approvedAt,
      ${completedAtExpression} AS completedAt, t.archived_at AS archivedAt,
      ROUND(CASE WHEN ${completedAtExpression} IS NOT NULL
        THEN TIMESTAMPDIFF(MINUTE, t.created_at, ${completedAtExpression}) / 60 END, 1) AS completionHours,
      (${statusExpression} <> 'completed' AND t.due_date < NOW()) AS isOverdue
     FROM tasks t
     JOIN users creator ON creator.id = t.created_by
     LEFT JOIN users approver ON approver.id = t.approved_by
     WHERE ${where}
     ORDER BY t.due_date IS NULL, t.due_date ASC, FIELD(t.priority, 'urgent', 'high', 'medium', 'low')`,
    values,
  );
  const [staffRows] = await pool.execute(
    `SELECT u.id AS userId, u.name AS userName, u.role AS userRole, u.is_active AS isActive,
      COUNT(filtered.id) AS assignedTasks,
      SUM(filtered.id IS NOT NULL AND (CASE WHEN filtered.recurring_schedule_id IS NOT NULL THEN ta.status ELSE filtered.status END) <> 'completed') AS openTasks,
      SUM(filtered.id IS NOT NULL AND (CASE WHEN filtered.recurring_schedule_id IS NOT NULL THEN ta.status ELSE filtered.status END) = 'completed') AS completedTasks,
      SUM(filtered.id IS NOT NULL AND (CASE WHEN filtered.recurring_schedule_id IS NOT NULL THEN ta.status ELSE filtered.status END) <> 'completed' AND filtered.due_date < NOW()) AS overdueTasks,
      ROUND(AVG(CASE WHEN filtered.id IS NOT NULL
        AND (CASE WHEN filtered.recurring_schedule_id IS NOT NULL THEN ta.completed_at ELSE filtered.completed_at END) IS NOT NULL
        THEN TIMESTAMPDIFF(MINUTE, filtered.created_at,
          CASE WHEN filtered.recurring_schedule_id IS NOT NULL THEN ta.completed_at ELSE filtered.completed_at END) / 60 END), 1) AS avgCompletionHours
     FROM users u
     LEFT JOIN task_assignees ta ON ta.user_id = u.id
     LEFT JOIN (SELECT t.* FROM tasks t WHERE ${where}) filtered ON filtered.id = ta.task_id
     WHERE (u.role IN ('manager', 'staff') OR EXISTS (
       SELECT 1 FROM task_assignees admin_ta WHERE admin_ta.user_id = u.id
     )) ${filters.assignedUserId ? `AND u.id = ${Number(filters.assignedUserId)}` : ''}
     GROUP BY u.id, u.name, u.role, u.is_active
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
    'Created At', 'Due Date', 'Completed At', 'Completion Hours', 'Overdue',
    'Approved By', 'Approved At', 'Archived', 'Archived At',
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
    task.approvedByName || '',
    csvDate(task.approvedAt),
    task.archivedAt ? 'Yes' : 'No',
    csvDate(task.archivedAt),
  ]);
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

router.get('/export.csv', async (req, res) => {
  const type = z.enum(reportTypes).parse(req.query.type || 'daily');
  const report = await getReport(type, req.query);
  const { from, to } = report.meta.filters;
  const filename = `unitrix-${type}-report-${from}-to-${to}.csv`;
  await logActivity(req.user.id, 'report.csv_exported', { type, from, to, rows: report.tasks.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.send(reportCsv(report));
});

router.get('/assignees', async (req, res) => {
  const [users] = await pool.execute(
    `SELECT u.id, u.name, u.role, u.is_active AS isActive
     FROM users u
     WHERE u.role IN ('manager', 'staff') OR EXISTS (
       SELECT 1 FROM task_assignees ta WHERE ta.user_id = u.id
     )
     ORDER BY u.is_active DESC, u.name ASC`,
  );
  return res.json({ users: users.map((user) => ({ ...user, isActive: Boolean(user.isActive), is_active: Number(user.isActive) })) });
});

router.get('/:type', async (req, res) => {
  const type = z.enum(reportTypes).parse(req.params.type);
  return res.json(await getReport(type, req.query));
});

export default router;

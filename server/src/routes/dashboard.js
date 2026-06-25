import { Router } from 'express';
import { pool } from '../config/database.js';
import { hasPermission } from '../utils/permissions.js';

const router = Router();

function number(value) {
  return Number(value || 0);
}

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

router.get('/', async (req, res) => {
  const canSeeOperations = hasPermission(req.user, 'reports.view') || hasPermission(req.user, 'tasks.approve');
  const today = londonToday();
  const weekStart = shiftDate(today, -6);
  const viewerId = Number(req.user.id);
  const staffWhere = req.user.role === 'staff'
    ? 'AND (t.created_by = ? OR EXISTS (SELECT 1 FROM task_assignees access_ta WHERE access_ta.task_id = t.id AND access_ta.user_id = ?))'
    : '';
  const staffValues = req.user.role === 'staff' ? [req.user.id, req.user.id] : [];
  const statusExpression = req.user.role === 'staff'
    ? `CASE WHEN t.recurring_schedule_id IS NOT NULL THEN
        (SELECT personal_ta.status FROM task_assignees personal_ta WHERE personal_ta.task_id = t.id AND personal_ta.user_id = ${viewerId} LIMIT 1)
       ELSE t.status END`
    : 't.status';

  const [summaryRows] = await pool.execute(
    `SELECT
      COUNT(*) AS total,
      SUM(${statusExpression} = 'completed') AS completed,
      SUM(${statusExpression} = 'in_progress') AS inProgress,
      SUM(${statusExpression} != 'completed' AND t.due_date < NOW()) AS overdue,
      SUM(${statusExpression} != 'completed' AND DATE(t.due_date) = CURRENT_DATE()) AS dueToday,
      SUM(${statusExpression} = 'completed' AND DATE(COALESCE(
        CASE WHEN t.recurring_schedule_id IS NOT NULL THEN
          (SELECT personal_done.completed_at FROM task_assignees personal_done WHERE personal_done.task_id = t.id AND personal_done.user_id = ${viewerId} LIMIT 1)
        ELSE t.completed_at END, t.completed_at)) = CURRENT_DATE()) AS completedToday,
      SUM(${statusExpression} = 'completed' AND COALESCE(
        CASE WHEN t.recurring_schedule_id IS NOT NULL THEN
          (SELECT personal_week.completed_at FROM task_assignees personal_week WHERE personal_week.task_id = t.id AND personal_week.user_id = ${viewerId} LIMIT 1)
        ELSE t.completed_at END, t.completed_at) >= ?) AS completedThisWeek,
      ROUND(AVG(CASE WHEN COALESCE(
        CASE WHEN t.recurring_schedule_id IS NOT NULL THEN
          (SELECT personal_avg.completed_at FROM task_assignees personal_avg WHERE personal_avg.task_id = t.id AND personal_avg.user_id = ${viewerId} LIMIT 1)
        ELSE t.completed_at END, t.completed_at) IS NOT NULL
        THEN TIMESTAMPDIFF(MINUTE, t.created_at, COALESCE(
          CASE WHEN t.recurring_schedule_id IS NOT NULL THEN
            (SELECT personal_avg2.completed_at FROM task_assignees personal_avg2 WHERE personal_avg2.task_id = t.id AND personal_avg2.user_id = ${viewerId} LIMIT 1)
          ELSE t.completed_at END, t.completed_at)) / 60 END), 1) AS avgCompletionHours
     FROM tasks t
     WHERE t.archived_at IS NULL ${staffWhere}`,
    [
      `${weekStart} 00:00:00`,
      ...staffValues,
    ],
  );

  const summaryRow = summaryRows[0];
  const total = number(summaryRow.total);
  const completed = number(summaryRow.completed);
  const stats = {
    total,
    completed,
    overdue: number(summaryRow.overdue),
    dueToday: number(summaryRow.dueToday),
    inProgress: number(summaryRow.inProgress),
    completedToday: number(summaryRow.completedToday),
    completedThisWeek: number(summaryRow.completedThisWeek),
    completionRate: total ? Math.round((completed / total) * 1000) / 10 : 0,
    avgCompletionHours: summaryRow.avgCompletionHours === null ? null : number(summaryRow.avgCompletionHours),
  };

  const [pendingRows] = canSeeOperations
    ? await pool.execute("SELECT COUNT(*) AS pendingApprovals FROM tasks WHERE approval_status = 'pending' AND archived_at IS NULL")
    : [[{ pendingApprovals: 0 }]];

  const [statusRows] = await pool.execute(
    `SELECT status_data.label, COUNT(*) AS total
     FROM (SELECT ${statusExpression} AS label FROM tasks t WHERE t.archived_at IS NULL ${staffWhere}) status_data
     GROUP BY status_data.label
     ORDER BY FIELD(status_data.label, 'todo', 'in_progress', 'waiting', 'completed')`,
    staffValues,
  );
  const [priorityRows] = await pool.execute(
    `SELECT t.priority AS label, COUNT(*) AS total
     FROM tasks t
     WHERE t.archived_at IS NULL ${staffWhere}
     GROUP BY t.priority
     ORDER BY FIELD(t.priority, 'urgent', 'high', 'medium', 'low')`,
    staffValues,
  );
  const [workloadRows] = canSeeOperations
    ? await pool.execute(
      `SELECT u.id AS userId, u.name AS userName, u.role AS userRole,
        COUNT(t.id) AS assigned,
        SUM(t.status <> 'completed') AS openTasks,
        SUM(t.status <> 'completed' AND t.due_date < NOW()) AS overdueTasks,
        SUM(t.status = 'completed') AS completedTasks
       FROM users u
       LEFT JOIN task_assignees ta ON ta.user_id = u.id
       LEFT JOIN tasks t ON t.id = ta.task_id AND t.archived_at IS NULL
       WHERE u.is_active = TRUE AND u.role IN ('manager', 'staff')
       GROUP BY u.id, u.name, u.role
       ORDER BY overdueTasks DESC, openTasks DESC, u.name ASC
       LIMIT 8`,
    )
    : [[]];
  const [recentTasks] = await pool.execute(
    `SELECT t.id, t.title, t.priority, t.status, t.due_date AS dueDate,
      COALESCE((SELECT GROUP_CONCAT(assigned.name ORDER BY assigned.name SEPARATOR ', ')
        FROM task_assignees ta JOIN users assigned ON assigned.id = ta.user_id
        WHERE ta.task_id = t.id), 'Unassigned') AS assigneeName
     FROM tasks t
     WHERE t.archived_at IS NULL ${staffWhere}
     ORDER BY t.updated_at DESC
     LIMIT 6`,
    staffValues,
  );
  const [activityRows] = canSeeOperations
    ? await pool.execute(
      `SELECT a.id, a.action, a.details, a.created_at AS createdAt, u.name AS userName
       FROM activity_logs a
       LEFT JOIN users u ON u.id = a.user_id
       ORDER BY a.created_at DESC
       LIMIT 8`,
    )
    : [[]];

  res.json({
    stats: { ...stats, pendingApprovals: number(pendingRows[0].pendingApprovals) },
    statusBreakdown: statusRows.map((item) => ({ label: item.label, total: number(item.total) })),
    priorityBreakdown: priorityRows.map((item) => ({ label: item.label, total: number(item.total) })),
    workload: workloadRows.map((item) => ({
      ...item,
      assigned: number(item.assigned),
      openTasks: number(item.openTasks),
      overdueTasks: number(item.overdueTasks),
      completedTasks: number(item.completedTasks),
    })),
    recentTasks,
    recentActivity: activityRows.map((item) => ({
      ...item,
      details: typeof item.details === 'string' && item.details ? JSON.parse(item.details) : item.details,
    })),
  });
});

export default router;

import { Router } from 'express';
import { pool } from '../config/database.js';

const router = Router();

router.get('/', async (req, res) => {
  const isStaff = req.user.role === 'staff';
  const fromClause = isStaff
    ? 'FROM tasks JOIN task_assignees ta ON ta.task_id = tasks.id AND ta.user_id = ?'
    : 'FROM tasks';
  const statusColumn = isStaff
    ? 'CASE WHEN tasks.recurring_schedule_id IS NOT NULL THEN ta.status ELSE tasks.status END'
    : 'tasks.status';
  const params = isStaff ? [req.user.id] : [];
  const [rows] = await pool.execute(
    `SELECT
      COUNT(*) AS total,
      SUM(${statusColumn} = 'completed') AS completed,
      SUM(${statusColumn} != 'completed' AND due_date < NOW()) AS overdue,
      SUM(${statusColumn} != 'completed' AND DATE(due_date) = CURRENT_DATE()) AS dueToday,
      SUM(${statusColumn} = 'in_progress') AS inProgress
    ${fromClause} WHERE archived_at IS NULL`,
    params,
  );

  const stats = rows[0];
  res.json({
    stats: {
      total: Number(stats.total || 0),
      completed: Number(stats.completed || 0),
      overdue: Number(stats.overdue || 0),
      dueToday: Number(stats.dueToday || 0),
      inProgress: Number(stats.inProgress || 0),
    },
  });
});

export default router;

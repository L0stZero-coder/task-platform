import { Router } from 'express';
import { pool } from '../config/database.js';

const router = Router();

router.get('/', async (req, res) => {
  const staffFilter = req.user.role === 'staff'
    ? 'AND EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = tasks.id AND ta.user_id = ?)'
    : '';
  const params = req.user.role === 'staff' ? [req.user.id] : [];
  const [rows] = await pool.execute(
    `SELECT
      COUNT(*) AS total,
      SUM(status = 'completed') AS completed,
      SUM(status != 'completed' AND due_date < NOW()) AS overdue,
      SUM(status != 'completed' AND DATE(due_date) = CURRENT_DATE()) AS dueToday,
      SUM(status = 'in_progress') AS inProgress
    FROM tasks WHERE archived_at IS NULL ${staffFilter}`,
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

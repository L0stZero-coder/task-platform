import { Router } from 'express';
import { z } from 'zod';
import { allowPermission } from '../middleware/auth.js';
import { pool } from '../config/database.js';

const router = Router();

const querySchema = z.object({
  limit: z.coerce.number().int().min(10).max(300).default(120),
  action: z.string().trim().max(100).optional(),
  userId: z.coerce.number().int().positive().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

router.use(allowPermission('audit.view'));

router.get('/', async (req, res) => {
  const filters = querySchema.parse(req.query);
  const clauses = [];
  const values = [];

  if (filters.action) {
    clauses.push('a.action = ?');
    values.push(filters.action);
  }
  if (filters.userId) {
    clauses.push('a.user_id = ?');
    values.push(filters.userId);
  }
  if (filters.from) {
    clauses.push('a.created_at >= ?');
    values.push(`${filters.from} 00:00:00`);
  }
  if (filters.to) {
    clauses.push('a.created_at < DATE_ADD(?, INTERVAL 1 DAY)');
    values.push(`${filters.to} 00:00:00`);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const [logs] = await pool.execute(
    `SELECT a.id, a.user_id AS userId, u.name AS userName, u.role AS userRole,
      a.action, a.details, a.created_at AS createdAt
     FROM activity_logs a
     LEFT JOIN users u ON u.id = a.user_id
     ${where}
     ORDER BY a.created_at DESC
     LIMIT ${filters.limit}`,
    values,
  );
  const [actions] = await pool.execute(
    'SELECT action, COUNT(*) AS total FROM activity_logs GROUP BY action ORDER BY action ASC',
  );

  res.json({
    logs: logs.map((item) => ({
      ...item,
      details: typeof item.details === 'string' && item.details ? JSON.parse(item.details) : item.details,
    })),
    actions: actions.map((item) => ({ action: item.action, total: Number(item.total) })),
  });
});

export default router;

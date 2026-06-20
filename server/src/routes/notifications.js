import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { broadcastEvent } from '../utils/events.js';

const router = Router();
const listSchema = z.object({
  unreadOnly: z.enum(['true', 'false']).default('false'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

router.get('/unread-count', async (req, res) => {
  const [rows] = await pool.execute(
    'SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND read_at IS NULL',
    [req.user.id],
  );
  res.json({ unread: Number(rows[0].unread) });
});

router.get('/', async (req, res) => {
  const filters = listSchema.parse(req.query);
  const unreadClause = filters.unreadOnly === 'true' ? 'AND n.read_at IS NULL' : '';
  const [rows] = await pool.execute(
    `SELECT n.id, n.type, n.title, n.message, n.task_id AS taskId,
      n.schedule_id AS scheduleId, n.read_at AS readAt, n.created_at AS createdAt
     FROM notifications n
     WHERE n.user_id = ? ${unreadClause}
     ORDER BY n.created_at DESC LIMIT ${filters.limit}`,
    [req.user.id],
  );
  res.json({ notifications: rows });
});

router.post('/read-all', async (req, res) => {
  const [result] = await pool.execute(
    'UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL',
    [req.user.id],
  );
  broadcastEvent('notifications.changed', { userId: req.user.id, action: 'read_all' });
  res.json({ updated: result.affectedRows });
});

router.patch('/:id/read', async (req, res) => {
  const notificationId = z.coerce.number().int().positive().parse(req.params.id);
  const { read } = z.object({ read: z.boolean().default(true) }).parse(req.body);
  const [result] = await pool.execute(
    'UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?',
    [read ? new Date() : null, notificationId, req.user.id],
  );
  if (!result.affectedRows) {
    const [existing] = await pool.execute('SELECT id FROM notifications WHERE id = ? AND user_id = ?', [notificationId, req.user.id]);
    if (!existing[0]) return res.status(404).json({ message: 'Notification not found.' });
  }
  broadcastEvent('notifications.changed', { userId: req.user.id, action: read ? 'read' : 'unread' });
  return res.json({ id: notificationId, read });
});

export default router;

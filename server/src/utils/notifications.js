import { pool } from '../config/database.js';

export async function createNotification({
  userId,
  type,
  title,
  message,
  taskId = null,
  scheduleId = null,
  dedupeKey = null,
}, connection = pool) {
  if (!userId) return false;
  const [result] = await connection.execute(
    `INSERT INTO notifications
      (user_id, type, title, message, task_id, schedule_id, dedupe_key)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE id = id`,
    [userId, type, title, message, taskId, scheduleId, dedupeKey],
  );
  return result.affectedRows === 1;
}

export async function notifyAssignments(task, connection = pool, recurring = false) {
  const userIds = [...new Set(task.assignedUserIds || (task.assignedUserId ? [task.assignedUserId] : []))];
  let created = 0;
  for (const userId of userIds) {
    if (await createNotification({
      userId,
      type: recurring ? 'recurring_task_created' : 'task_assigned',
      title: recurring ? 'Recurring task ready' : 'New task assigned',
      message: task.title,
      taskId: task.id,
      scheduleId: task.scheduleId || null,
    }, connection)) created += 1;
  }
  return created;
}

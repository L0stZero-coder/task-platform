import { pool } from '../config/database.js';
import { logActivity } from '../utils/activity.js';
import { broadcastEvent } from '../utils/events.js';
import { notifyAssignments } from '../utils/notifications.js';

const recurrenceMs = { daily: 24 * 60 * 60 * 1000, weekly: 7 * 24 * 60 * 60 * 1000 };
let running = false;

function nextOccurrence(value, frequency) {
  return new Date(new Date(value).getTime() + recurrenceMs[frequency]);
}

async function generateRecurringTasks(connection) {
  const [schedules] = await connection.execute(
    `SELECT id FROM recurring_task_schedules
     WHERE is_active = TRUE AND next_run_at <= NOW()
     ORDER BY next_run_at ASC LIMIT 100`,
  );
  let created = 0;

  for (const item of schedules) {
    const generatedTaskIds = [];
    await connection.beginTransaction();
    try {
      const [rows] = await connection.execute(
        `SELECT id, title, description, priority, created_by AS createdBy,
          frequency, due_after_hours AS dueAfterHours,
          next_run_at AS nextRunAt, is_active AS isActive
         FROM recurring_task_schedules WHERE id = ? FOR UPDATE`,
        [item.id],
      );
      const schedule = rows[0];
      if (!schedule?.isActive) {
        await connection.commit();
        continue;
      }
      const [assigneeRows] = await connection.execute(
        'SELECT user_id AS userId FROM recurring_task_assignees WHERE schedule_id = ?',
        [schedule.id],
      );
      const assignedUserIds = assigneeRows.map((row) => Number(row.userId));

      let occurrence = new Date(schedule.nextRunAt);
      let lastRun = null;
      let generatedForSchedule = 0;
      const now = Date.now();
      while (occurrence.getTime() <= now && generatedForSchedule < 31) {
        const dueDate = new Date(occurrence.getTime() + Number(schedule.dueAfterHours) * 60 * 60 * 1000);
        const [result] = await connection.execute(
          `INSERT IGNORE INTO tasks
            (title, description, priority, assigned_user_id, created_by, due_date, recurring_schedule_id, scheduled_for)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [schedule.title, schedule.description, schedule.priority, assignedUserIds[0] || null, schedule.createdBy, dueDate, schedule.id, occurrence],
        );
        if (result.insertId) {
          if (assignedUserIds.length) {
            const placeholders = assignedUserIds.map(() => '(?, ?, ?)').join(', ');
            const assigneeValues = assignedUserIds.flatMap((userId) => [result.insertId, userId, schedule.createdBy]);
            await connection.execute(
              `INSERT INTO task_assignees (task_id, user_id, assigned_by) VALUES ${placeholders}`,
              assigneeValues,
            );
          }
          await notifyAssignments({
            id: result.insertId,
            title: schedule.title,
            assignedUserIds,
            scheduleId: schedule.id,
          }, connection, true);
          await logActivity(schedule.createdBy, 'recurring_task.generated', {
            taskId: result.insertId,
            scheduleId: schedule.id,
            scheduledFor: occurrence.toISOString(),
          }, connection);
          generatedTaskIds.push(result.insertId);
          created += 1;
        }
        lastRun = occurrence;
        occurrence = nextOccurrence(occurrence, schedule.frequency);
        generatedForSchedule += 1;
      }

      if (lastRun) {
        await connection.execute(
          'UPDATE recurring_task_schedules SET last_run_at = ?, next_run_at = ? WHERE id = ?',
          [lastRun, occurrence, schedule.id],
        );
      }
      await connection.commit();
      for (const taskId of generatedTaskIds) {
        broadcastEvent('tasks.changed', { taskId, action: 'recurring_task_generated' });
      }
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  }
  return created;
}

async function generateDeadlineNotifications(connection) {
  const [dueSoon] = await connection.execute(
    `INSERT INTO notifications (user_id, type, title, message, task_id, dedupe_key)
     SELECT ta.user_id, 'task_due_soon', 'Task due soon', t.title, t.id,
       CONCAT('task:', t.id, ':user:', ta.user_id, ':due-soon:', DATE_FORMAT(t.due_date, '%Y%m%d%H%i'))
     FROM tasks t JOIN task_assignees ta ON ta.task_id = t.id
     WHERE t.archived_at IS NULL
       AND ((t.recurring_schedule_id IS NOT NULL AND ta.status <> 'completed')
         OR (t.recurring_schedule_id IS NULL AND t.status <> 'completed'))
       AND t.due_date > NOW() AND t.due_date <= DATE_ADD(NOW(), INTERVAL 24 HOUR)
     ON DUPLICATE KEY UPDATE dedupe_key = VALUES(dedupe_key)`,
  );
  const [overdue] = await connection.execute(
    `INSERT INTO notifications (user_id, type, title, message, task_id, dedupe_key)
     SELECT ta.user_id, 'task_overdue', 'Task overdue', t.title, t.id,
       CONCAT('task:', t.id, ':user:', ta.user_id, ':overdue:', DATE_FORMAT(t.due_date, '%Y%m%d%H%i'))
     FROM tasks t JOIN task_assignees ta ON ta.task_id = t.id
     WHERE t.archived_at IS NULL
       AND ((t.recurring_schedule_id IS NOT NULL AND ta.status <> 'completed')
         OR (t.recurring_schedule_id IS NULL AND t.status <> 'completed'))
       AND t.due_date < NOW()
     ON DUPLICATE KEY UPDATE dedupe_key = VALUES(dedupe_key)`,
  );
  return { dueSoon: dueSoon.affectedRows, overdue: overdue.affectedRows };
}

export async function processAutomation() {
  if (running) return { skipped: true, recurringTasksCreated: 0, dueSoon: 0, overdue: 0 };
  running = true;
  let connection;
  let lockAcquired = false;
  try {
    connection = await pool.getConnection();
    const [lockRows] = await connection.query("SELECT GET_LOCK('wye_task_automation', 0) AS acquired");
    lockAcquired = Boolean(lockRows[0].acquired);
    if (!lockAcquired) return { skipped: true, recurringTasksCreated: 0, dueSoon: 0, overdue: 0 };
    const recurringTasksCreated = await generateRecurringTasks(connection);
    const notifications = await generateDeadlineNotifications(connection);
    if (notifications.dueSoon || notifications.overdue) {
      broadcastEvent('notifications.changed', { action: 'deadline_notifications' });
    }
    return { skipped: false, recurringTasksCreated, ...notifications };
  } finally {
    try {
      if (lockAcquired && connection) await connection.query("SELECT RELEASE_LOCK('wye_task_automation')");
    } finally {
      connection?.release();
      running = false;
    }
  }
}

export function startAutomation() {
  processAutomation().catch((error) => console.error('Task automation failed:', error));
  const timer = setInterval(() => {
    processAutomation().catch((error) => console.error('Task automation failed:', error));
  }, 60_000);
  timer.unref();
}

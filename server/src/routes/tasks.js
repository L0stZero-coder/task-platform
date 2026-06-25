import { Router } from 'express';
import { mkdir, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { allowPermission } from '../middleware/auth.js';
import { logActivity } from '../utils/activity.js';
import { broadcastEvent } from '../utils/events.js';
import { createNotification, notifyAssignments } from '../utils/notifications.js';
import { hasPermission } from '../utils/permissions.js';
import { recalculateTaskStatus } from '../utils/taskStatus.js';

const router = Router();
const statuses = ['todo', 'in_progress', 'waiting', 'completed'];
const priorities = ['low', 'medium', 'high', 'urgent'];

const taskSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(5000).optional().default(''),
  priority: z.enum(priorities).default('medium'),
  assignedUserIds: z.array(z.coerce.number().int().positive()).max(50).default([]),
  teamLeaderUserId: z.coerce.number().int().positive().nullable().optional().default(null),
  dueDate: z.string().datetime({ offset: true }).nullable().optional(),
});

const taskUpdateSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(5000).optional(),
  priority: z.enum(priorities).optional(),
  assignedUserIds: z.array(z.coerce.number().int().positive()).max(50).optional(),
  teamLeaderUserId: z.coerce.number().int().positive().nullable().optional(),
  dueDate: z.string().datetime({ offset: true }).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'Provide at least one task change.',
});

const listFiltersSchema = z.object({
  status: z.enum(statuses).optional(),
  priority: z.enum(priorities).optional(),
  approvalStatus: z.enum(['pending', 'approved']).optional(),
  assignedUserId: z.coerce.number().int().positive().optional(),
  overdue: z.enum(['true', 'false']).optional(),
  archived: z.enum(['exclude', 'only', 'include']).default('exclude'),
});

const statusSchema = z.object({ status: z.enum(statuses) });
const noteSchema = z.object({ note: z.string().trim().min(1).max(2000) });
const attachmentSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  dataBase64: z.string().min(10),
});
const feedbackSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().min(1).max(2000),
});
const archiveSchema = z.object({ archived: z.boolean() });
const maxAttachmentBytes = Number(process.env.MAX_ATTACHMENT_BYTES || 5 * 1024 * 1024);
const attachmentStorageRoot = process.env.ATTACHMENT_STORAGE_DIR
  || fileURLToPath(new URL('../../../.local/task-attachments/', import.meta.url));

function safeFileName(fileName) {
  const cleaned = [...fileName]
    .map((character) => (character.charCodeAt(0) < 32 || '<>:"/\\|?*'.includes(character)) ? '-' : character)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 160) || `photo-${Date.now()}`;
}

function attachmentPath(relativePath) {
  const resolved = path.resolve(attachmentStorageRoot, relativePath);
  const root = path.resolve(attachmentStorageRoot);
  if (!resolved.startsWith(root)) {
    const error = new Error('Invalid attachment path.');
    error.status = 400;
    throw error;
  }
  return resolved;
}

async function removeAttachmentFile(relativePath) {
  if (!relativePath) return;
  await unlink(attachmentPath(relativePath)).catch(() => {});
}

async function loadTaskAccess(connection, taskId, user, lock = false) {
  const [rows] = await connection.execute(
    `SELECT t.id, t.title, t.created_by AS createdBy, t.archived_at AS archivedAt,
      EXISTS (SELECT 1 FROM task_assignees access_ta WHERE access_ta.task_id = t.id AND access_ta.user_id = ?) AS isAssigned
     FROM tasks t WHERE t.id = ? ${lock ? 'FOR UPDATE' : ''}`,
    [user.id, taskId],
  );
  const task = rows[0];
  assertTaskAccess(task, user);
  return task;
}

async function validateAssignees(assignedUserIds, actor) {
  const uniqueIds = [...new Set(assignedUserIds || [])];
  if (!uniqueIds.length) return uniqueIds;
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const [rows] = await pool.execute(
    `SELECT id, role, is_active AS isActive FROM users WHERE id IN (${placeholders})`,
    uniqueIds,
  );
  const eligibleIds = rows
    .filter((user) => user.isActive && (actor.role === 'staff'
      ? user.role === 'staff'
      : (['manager', 'staff'].includes(user.role)
        || (actor.role === 'admin' && user.role === 'admin' && Number(user.id) === Number(actor.id)))))
    .map((user) => Number(user.id));
  if (eligibleIds.length !== uniqueIds.length) {
    const error = new Error(actor.role === 'staff'
      ? 'Staff-created tasks can only be assigned to active Staff accounts.'
      : 'Tasks can be assigned to active Managers, Staff, or your own Admin account.');
    error.status = 400;
    throw error;
  }
  return uniqueIds;
}

async function validateTeamLeader(teamLeaderUserId, assignedUserIds, connection = pool) {
  if (!teamLeaderUserId) return null;
  if (!assignedUserIds.includes(Number(teamLeaderUserId))) {
    const error = new Error('The Team Leader must also be assigned to this task.');
    error.status = 400;
    throw error;
  }
  const [rows] = await connection.execute(
    "SELECT id FROM users WHERE id = ? AND role = 'staff' AND is_active = TRUE",
    [teamLeaderUserId],
  );
  if (!rows[0]) {
    const error = new Error('The Team Leader must be an active Staff account.');
    error.status = 400;
    throw error;
  }
  return Number(teamLeaderUserId);
}

async function setTaskAssignees(connection, taskId, userIds, assignedBy) {
  const [taskRows] = await connection.execute(
    'SELECT status, completed_at AS completedAt, recurring_schedule_id AS recurringScheduleId FROM tasks WHERE id = ?',
    [taskId],
  );
  const task = taskRows[0];
  if (userIds.length) {
    const placeholders = userIds.map(() => '?').join(', ');
    await connection.execute(
      `DELETE FROM task_assignees WHERE task_id = ? AND user_id NOT IN (${placeholders})`,
      [taskId, ...userIds],
    );
  } else {
    await connection.execute('DELETE FROM task_assignees WHERE task_id = ?', [taskId]);
  }
  if (userIds.length) {
    const placeholders = userIds.map(() => '(?, ?, ?, ?, ?)').join(', ');
    const initialStatus = task.recurringScheduleId ? 'todo' : task.status;
    const initialCompletedAt = initialStatus === 'completed' ? task.completedAt : null;
    const values = userIds.flatMap((userId) => [taskId, userId, assignedBy, initialStatus, initialCompletedAt]);
    await connection.execute(
      `INSERT IGNORE INTO task_assignees (task_id, user_id, assigned_by, status, completed_at) VALUES ${placeholders}`,
      values,
    );
  }
  await connection.execute('UPDATE tasks SET assigned_user_id = ? WHERE id = ?', [userIds[0] || null, taskId]);
  if (task.recurringScheduleId) await recalculateTaskStatus(connection, taskId);
}

function normalizeTask(task, user) {
  let assignees = task.assignees || [];
  if (typeof assignees === 'string') assignees = JSON.parse(assignees);
  assignees = assignees.map((assignee) => ({
    id: Number(assignee.id),
    name: assignee.name,
    role: assignee.role,
    isActive: Boolean(assignee.isActive),
    status: assignee.status,
    completedAt: assignee.completedAt || null,
  }));
  const viewerAssignment = user && task.recurringScheduleId
    ? assignees.find((assignee) => assignee.id === Number(user.id))
    : null;
  return {
    ...task,
    overallStatus: task.status,
    overallCompletedAt: task.completedAt,
    status: viewerAssignment?.status || task.status,
    completedAt: viewerAssignment ? viewerAssignment.completedAt : task.completedAt,
    assignees,
    assignedUserIds: assignees.map((assignee) => assignee.id),
    assignedUserId: assignees[0]?.id || null,
    assigneeName: assignees.map((assignee) => assignee.name).join(', ') || null,
    teamLeaderUserId: task.teamLeaderUserId ? Number(task.teamLeaderUserId) : null,
    approvedBy: task.approvedBy ? Number(task.approvedBy) : null,
  };
}

function taskQuery(whereClause = '') {
  return `
    SELECT t.id, t.title, t.description, t.priority, t.status,
      t.approval_status AS approvalStatus,
      t.created_by AS createdBy,
      t.team_leader_user_id AS teamLeaderUserId,
      t.due_date AS dueDate, t.completed_at AS completedAt,
      t.archived_at AS archivedAt, t.archived_by AS archivedBy,
      t.approved_by AS approvedBy, t.approved_at AS approvedAt,
      t.recurring_schedule_id AS recurringScheduleId, t.scheduled_for AS scheduledFor,
      t.created_at AS createdAt, t.updated_at AS updatedAt,
      COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT(
        'id', assigned.id, 'name', assigned.name, 'role', assigned.role, 'isActive', assigned.is_active,
        'status', ta.status, 'completedAt', ta.completed_at
      )) FROM task_assignees ta
        JOIN users assigned ON assigned.id = ta.user_id
        WHERE ta.task_id = t.id), JSON_ARRAY()) AS assignees,
      creator.name AS creatorName,
      team_leader.name AS teamLeaderName,
      approver.name AS approvedByName,
      archiver.name AS archiverName
    FROM tasks t
    JOIN users creator ON creator.id = t.created_by
    LEFT JOIN users team_leader ON team_leader.id = t.team_leader_user_id
    LEFT JOIN users approver ON approver.id = t.approved_by
    LEFT JOIN users archiver ON archiver.id = t.archived_by
    ${whereClause}
    ORDER BY FIELD(t.priority, 'urgent', 'high', 'medium', 'low'), t.due_date IS NULL, t.due_date ASC, t.created_at DESC
  `;
}

function assertTaskAccess(task, user) {
  if (!task) {
    const error = new Error('Task not found.');
    error.status = 404;
    throw error;
  }
  const assigned = task.isAssigned ?? task.assignedUserIds?.includes(Number(user.id));
  const created = Number(task.createdBy) === Number(user.id);
  if (user.role === 'staff' && ((!assigned && !created) || task.archivedAt)) {
    const error = new Error('You can only access active tasks assigned to you or created by you.');
    error.status = 403;
    throw error;
  }
}

router.get('/', async (req, res) => {
  const filters = listFiltersSchema.parse(req.query);
  const clauses = [];
  const values = [];

  if (req.user.role === 'staff') {
    clauses.push('(t.created_by = ? OR EXISTS (SELECT 1 FROM task_assignees access_ta WHERE access_ta.task_id = t.id AND access_ta.user_id = ?))', 't.archived_at IS NULL');
    values.push(req.user.id, req.user.id);
  } else if (filters.archived === 'only') {
    clauses.push('t.archived_at IS NOT NULL');
  } else if (filters.archived === 'exclude') {
    clauses.push('t.archived_at IS NULL');
  }
  if (filters.status && req.user.role === 'staff') {
    clauses.push(`((t.recurring_schedule_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM task_assignees status_ta
      WHERE status_ta.task_id = t.id AND status_ta.user_id = ? AND status_ta.status = ?
    )) OR (t.recurring_schedule_id IS NULL AND t.status = ?))`);
    values.push(req.user.id, filters.status, filters.status);
  } else if (filters.status) {
    clauses.push('t.status = ?'); values.push(filters.status);
  }
  if (filters.priority) { clauses.push('t.priority = ?'); values.push(filters.priority); }
  if (filters.approvalStatus) { clauses.push('t.approval_status = ?'); values.push(filters.approvalStatus); }
  if (filters.assignedUserId && req.user.role !== 'staff') {
    clauses.push('EXISTS (SELECT 1 FROM task_assignees filter_ta WHERE filter_ta.task_id = t.id AND filter_ta.user_id = ?)'); values.push(filters.assignedUserId);
  }
  if (filters.overdue === 'true' && req.user.role === 'staff') {
    clauses.push(`t.due_date < NOW() AND (
      (t.recurring_schedule_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM task_assignees overdue_ta
        WHERE overdue_ta.task_id = t.id AND overdue_ta.user_id = ? AND overdue_ta.status <> 'completed'
      )) OR (t.recurring_schedule_id IS NULL AND t.status <> 'completed')
    )`);
    values.push(req.user.id);
  } else if (filters.overdue === 'true') {
    clauses.push("t.due_date < NOW() AND t.status <> 'completed'");
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const [tasks] = await pool.execute(taskQuery(where), values);
  res.json({ tasks: tasks.map((task) => normalizeTask(task, req.user)) });
});

router.get('/:id', async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const [tasks] = await pool.execute(taskQuery('WHERE t.id = ?'), [taskId]);
  const task = tasks[0] ? normalizeTask(tasks[0], req.user) : null;
  assertTaskAccess(task, req.user);

  const [notes] = await pool.execute(
    `SELECT n.id, n.task_id AS taskId, n.user_id AS userId, n.note,
      n.created_at AS createdAt, u.name AS userName, u.role AS userRole
     FROM task_notes n JOIN users u ON u.id = n.user_id
     WHERE n.task_id = ? ORDER BY n.created_at DESC`,
    [taskId],
  );
  const [history] = await pool.execute(
    `SELECT h.id, h.old_status AS oldStatus, h.new_status AS newStatus,
      h.changed_by AS changedBy, h.changed_at AS changedAt, u.name AS changedByName
     FROM task_history h JOIN users u ON u.id = h.changed_by
     WHERE h.task_id = ? ORDER BY h.changed_at DESC`,
    [taskId],
  );
  const [activity] = await pool.execute(
    `SELECT a.id, a.action, a.details, a.created_at AS createdAt,
      a.user_id AS userId, u.name AS userName
     FROM activity_logs a LEFT JOIN users u ON u.id = a.user_id
     WHERE CAST(JSON_UNQUOTE(JSON_EXTRACT(a.details, '$.taskId')) AS UNSIGNED) = ?
     ORDER BY a.created_at DESC`,
    [taskId],
  );
  const canViewAllFeedback = ['admin', 'manager'].includes(req.user.role)
    || Number(task.teamLeaderUserId) === Number(req.user.id);
  const [feedback] = await pool.execute(
    `SELECT f.id, f.task_id AS taskId, f.reviewer_user_id AS reviewerUserId,
      f.reviewee_user_id AS revieweeUserId, f.rating, f.comment,
      f.created_at AS createdAt, f.updated_at AS updatedAt,
      reviewer.name AS reviewerName, reviewee.name AS revieweeName
     FROM task_performance_feedback f
     JOIN users reviewer ON reviewer.id = f.reviewer_user_id
     JOIN users reviewee ON reviewee.id = f.reviewee_user_id
     WHERE f.task_id = ? ${canViewAllFeedback ? '' : 'AND f.reviewee_user_id = ?'}
     ORDER BY reviewee.name ASC`,
    canViewAllFeedback ? [taskId] : [taskId, req.user.id],
  );
  const [attachments] = await pool.execute(
    `SELECT a.id, a.task_id AS taskId, a.user_id AS userId, a.file_name AS fileName,
      a.mime_type AS mimeType, a.file_size AS fileSize, a.created_at AS createdAt,
      u.name AS userName
     FROM task_attachments a
     JOIN users u ON u.id = a.user_id
     WHERE a.task_id = ?
     ORDER BY a.created_at DESC`,
    [taskId],
  );
  res.json({ task, notes, history, activity, feedback, attachments });
});

router.post('/:id/attachments', async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const input = attachmentSchema.parse(req.body);
  const base64 = input.dataBase64.includes(',')
    ? input.dataBase64.slice(input.dataBase64.indexOf(',') + 1)
    : input.dataBase64;
  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length || buffer.length > maxAttachmentBytes) {
    return res.status(400).json({ message: `Photos must be between 1 byte and ${Math.round(maxAttachmentBytes / 1024 / 1024)} MB.` });
  }

  const connection = await pool.getConnection();
  let attachment;
  try {
    await connection.beginTransaction();
    const task = await loadTaskAccess(connection, taskId, req.user, true);
    if (task.archivedAt) {
      const error = new Error('Restore the task before adding photos.');
      error.status = 400;
      throw error;
    }

    const name = safeFileName(input.fileName);
    const relativePath = `${taskId}/${randomUUID()}-${name}`;
    const fullPath = attachmentPath(relativePath);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, buffer);

    const [result] = await connection.execute(
      `INSERT INTO task_attachments (task_id, user_id, file_name, mime_type, file_size, storage_path)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [taskId, req.user.id, name, input.mimeType, buffer.length, relativePath],
    );
    attachment = {
      id: result.insertId,
      taskId,
      userId: req.user.id,
      userName: req.user.name,
      fileName: name,
      mimeType: input.mimeType,
      fileSize: buffer.length,
      createdAt: new Date().toISOString(),
    };
    await logActivity(req.user.id, 'task.attachment_added', { taskId, attachmentId: result.insertId }, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  broadcastEvent('tasks.changed', { taskId, action: 'attachment_added' });
  res.status(201).json({ attachment });
});

router.get('/:id/attachments/:attachmentId/content', async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const attachmentId = z.coerce.number().int().positive().parse(req.params.attachmentId);
  await loadTaskAccess(pool, taskId, req.user);
  const [rows] = await pool.execute(
    `SELECT file_name AS fileName, mime_type AS mimeType, storage_path AS storagePath
     FROM task_attachments WHERE id = ? AND task_id = ? LIMIT 1`,
    [attachmentId, taskId],
  );
  const attachment = rows[0];
  if (!attachment) return res.status(404).json({ message: 'Attachment not found.' });
  const bytes = await readFile(attachmentPath(attachment.storagePath));
  res.setHeader('Content-Type', attachment.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${attachment.fileName.replaceAll('"', '')}"`);
  res.setHeader('Cache-Control', 'private, max-age=60');
  return res.send(bytes);
});

router.delete('/:id/attachments/:attachmentId', async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const attachmentId = z.coerce.number().int().positive().parse(req.params.attachmentId);
  const connection = await pool.getConnection();
  let storagePath;
  try {
    await connection.beginTransaction();
    await loadTaskAccess(connection, taskId, req.user, true);
    const [rows] = await connection.execute(
      'SELECT user_id AS userId, storage_path AS storagePath FROM task_attachments WHERE id = ? AND task_id = ? FOR UPDATE',
      [attachmentId, taskId],
    );
    const attachment = rows[0];
    if (!attachment) {
      const error = new Error('Attachment not found.');
      error.status = 404;
      throw error;
    }
    if (Number(attachment.userId) !== Number(req.user.id) && !hasPermission(req.user, 'tasks.delete')) {
      const error = new Error('You can only delete your own photos.');
      error.status = 403;
      throw error;
    }
    storagePath = attachment.storagePath;
    await connection.execute('DELETE FROM task_attachments WHERE id = ?', [attachmentId]);
    await logActivity(req.user.id, 'task.attachment_deleted', { taskId, attachmentId }, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  await removeAttachmentFile(storagePath);
  broadcastEvent('tasks.changed', { taskId, action: 'attachment_deleted' });
  return res.status(204).send();
});

router.post('/', allowPermission('tasks.create'), async (req, res) => {
  const input = taskSchema.parse(req.body);
  const assignedUserIds = await validateAssignees(input.assignedUserIds, req.user);
  const teamLeaderUserId = await validateTeamLeader(input.teamLeaderUserId, assignedUserIds);
  const approvalStatus = req.user.role === 'staff' ? 'pending' : 'approved';
  const approvedBy = approvalStatus === 'approved' ? req.user.id : null;
  const approvedAt = approvalStatus === 'approved' ? new Date() : null;
  const connection = await pool.getConnection();
  let taskId;
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute(
      `INSERT INTO tasks (title, description, priority, approval_status, assigned_user_id,
        team_leader_user_id, created_by, due_date, approved_by, approved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.title, input.description || null, input.priority, approvalStatus,
        assignedUserIds[0] || null, teamLeaderUserId, req.user.id,
        input.dueDate ? new Date(input.dueDate) : null, approvedBy, approvedAt],
    );
    taskId = result.insertId;
    await setTaskAssignees(connection, taskId, assignedUserIds, req.user.id);
    await notifyAssignments({ id: taskId, title: input.title, assignedUserIds }, connection);
    if (approvalStatus === 'pending') {
      const [approvers] = await connection.execute(
        "SELECT id FROM users WHERE role IN ('admin', 'manager') AND is_active = TRUE",
      );
      for (const approver of approvers) {
        await createNotification({
          userId: approver.id,
          type: 'task_approval_required',
          title: 'Task approval required',
          message: `${req.user.name}: ${input.title}`,
          taskId,
        }, connection);
      }
    }
    await logActivity(req.user.id, 'task.created', { taskId }, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  broadcastEvent('tasks.changed', { taskId, action: 'created' });
  const [tasks] = await pool.execute(taskQuery('WHERE t.id = ?'), [taskId]);
  return res.status(201).json({ task: normalizeTask(tasks[0], req.user) });
});

router.patch('/:id', allowPermission('tasks.edit'), async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const input = taskUpdateSchema.parse(req.body);
  const assignedUserIds = Object.hasOwn(input, 'assignedUserIds')
    ? await validateAssignees(input.assignedUserIds, req.user)
    : null;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existingRows] = await connection.execute(
      `SELECT id, title, team_leader_user_id AS teamLeaderUserId,
        archived_at AS archivedAt FROM tasks WHERE id = ? FOR UPDATE`,
      [taskId],
    );
    const existing = existingRows[0];
    if (!existing) {
      const error = new Error('Task not found.');
      error.status = 404;
      throw error;
    }
    if (existing.archivedAt) {
      const error = new Error('Restore the task before editing it.');
      error.status = 400;
      throw error;
    }
    const [existingAssigneeRows] = await connection.execute(
      'SELECT user_id AS userId FROM task_assignees WHERE task_id = ?',
      [taskId],
    );
    const existingAssigneeIds = existingAssigneeRows.map((row) => Number(row.userId));
    const effectiveAssigneeIds = assignedUserIds || existingAssigneeIds;
    let teamLeaderUserId = existing.teamLeaderUserId ? Number(existing.teamLeaderUserId) : null;
    if (Object.hasOwn(input, 'teamLeaderUserId')) {
      teamLeaderUserId = await validateTeamLeader(input.teamLeaderUserId, effectiveAssigneeIds, connection);
    } else if (teamLeaderUserId && !effectiveAssigneeIds.includes(teamLeaderUserId)) {
      teamLeaderUserId = null;
    }
    const teamLeaderChanged = teamLeaderUserId !== (existing.teamLeaderUserId ? Number(existing.teamLeaderUserId) : null);

    const fields = [];
    const values = [];
    const mappings = {
      title: ['title', (value) => value],
      description: ['description', (value) => value || null],
      priority: ['priority', (value) => value],
      dueDate: ['due_date', (value) => value ? new Date(value) : null],
    };
    for (const [key, value] of Object.entries(input)) {
      if (key === 'assignedUserIds' || key === 'teamLeaderUserId') continue;
      const [column, transform] = mappings[key];
      fields.push(`${column} = ?`);
      values.push(transform(value));
    }
    if (teamLeaderChanged) {
      fields.push('team_leader_user_id = ?');
      values.push(teamLeaderUserId);
    }
    if (fields.length) {
      values.push(taskId);
      await connection.execute(`UPDATE tasks SET ${fields.join(', ')} WHERE id = ?`, values);
    }
    if (assignedUserIds) {
      await setTaskAssignees(connection, taskId, assignedUserIds, req.user.id);
      const addedUserIds = assignedUserIds.filter((userId) => !existingAssigneeIds.includes(userId));
      await notifyAssignments({ id: taskId, title: input.title || existing.title, assignedUserIds: addedUserIds }, connection);
    }
    if (Object.hasOwn(input, 'dueDate') || assignedUserIds) {
      await connection.execute(
        `UPDATE notifications SET read_at = COALESCE(read_at, NOW())
         WHERE task_id = ? AND type IN ('task_due_soon', 'task_overdue')`,
        [taskId],
      );
    }
    await logActivity(req.user.id, 'task.updated', { taskId, fields: Object.keys(input) }, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  broadcastEvent('tasks.changed', { taskId, action: 'updated' });
  const [tasks] = await pool.execute(taskQuery('WHERE t.id = ?'), [taskId]);
  return res.json({ task: normalizeTask(tasks[0], req.user) });
});

router.patch('/:id/status', async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const { status } = statusSchema.parse(req.body);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT t.id, t.title, t.status, t.created_by AS createdBy, t.archived_at AS archivedAt,
        t.recurring_schedule_id AS recurringScheduleId,
        EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = ?) AS isAssigned
       FROM tasks t WHERE t.id = ? FOR UPDATE`,
      [req.user.id, taskId],
    );
    const task = rows[0];
    assertTaskAccess(task, req.user);
    if (task.archivedAt) {
      const error = new Error('Restore the task before changing its status.');
      error.status = 400;
      throw error;
    }

    const personalStatus = Boolean(task.recurringScheduleId) && Boolean(task.isAssigned);
    let previousStatus = task.status;
    let overallStatus;
    if (personalStatus) {
      const [assignmentRows] = await connection.execute(
        'SELECT status FROM task_assignees WHERE task_id = ? AND user_id = ? FOR UPDATE',
        [taskId, req.user.id],
      );
      previousStatus = assignmentRows[0].status;
      await connection.execute(
        `UPDATE task_assignees SET status = ?,
          completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, CURRENT_TIMESTAMP) ELSE NULL END
         WHERE task_id = ? AND user_id = ?`,
        [status, status, taskId, req.user.id],
      );
      overallStatus = await recalculateTaskStatus(connection, taskId);
    } else {
      const [assignmentResult] = await connection.execute(
        `UPDATE task_assignees SET status = ?,
          completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, CURRENT_TIMESTAMP) ELSE NULL END
         WHERE task_id = ?`,
        [status, status, taskId],
      );
      if (assignmentResult.affectedRows) {
        overallStatus = await recalculateTaskStatus(connection, taskId);
      } else {
        overallStatus = status;
        await connection.execute(
          `UPDATE tasks SET status = ?,
            completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, CURRENT_TIMESTAMP) ELSE NULL END
           WHERE id = ?`,
          [status, status, taskId],
        );
      }
    }
    await connection.execute(
      'INSERT INTO task_history (task_id, old_status, new_status, changed_by) VALUES (?, ?, ?, ?)',
      [taskId, previousStatus, status, req.user.id],
    );
    if (status === 'completed') {
      await connection.execute(
        `UPDATE notifications SET read_at = COALESCE(read_at, NOW())
         WHERE task_id = ? AND type IN ('task_due_soon', 'task_overdue')
           AND (? = FALSE OR user_id = ?)`,
        [taskId, personalStatus, req.user.id],
      );
      if (overallStatus === 'completed' && task.status !== 'completed' && Number(task.createdBy) !== Number(req.user.id)) {
        await createNotification({
          userId: task.createdBy,
          type: 'task_completed',
          title: 'Task completed',
          message: task.title,
          taskId,
        }, connection);
      }
    }
    await logActivity(req.user.id, 'task.status_changed', {
      taskId,
      from: previousStatus,
      to: status,
      scope: personalStatus ? 'personal' : 'all_assignees',
      overallStatus,
    }, connection);
    await connection.commit();
    broadcastEvent('tasks.changed', { taskId, action: 'status_changed' });
    const [tasks] = await pool.execute(taskQuery('WHERE t.id = ?'), [taskId]);
    return res.json({ task: normalizeTask(tasks[0], req.user) });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

router.patch('/:id/approval', allowPermission('tasks.approve'), async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT id, title, created_by AS createdBy, approval_status AS approvalStatus,
        archived_at AS archivedAt FROM tasks WHERE id = ? FOR UPDATE`,
      [taskId],
    );
    const task = rows[0];
    if (!task) {
      const error = new Error('Task not found.');
      error.status = 404;
      throw error;
    }
    if (task.archivedAt) {
      const error = new Error('Restore the task before approving it.');
      error.status = 400;
      throw error;
    }
    if (task.approvalStatus !== 'approved') {
      await connection.execute(
        `UPDATE tasks SET approval_status = 'approved', approved_by = ?, approved_at = NOW()
         WHERE id = ?`,
        [req.user.id, taskId],
      );
      await createNotification({
        userId: task.createdBy,
        type: 'task_approved',
        title: 'Task approved',
        message: task.title,
        taskId,
      }, connection);
      await logActivity(req.user.id, 'task.approved', { taskId }, connection);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  broadcastEvent('tasks.changed', { taskId, action: 'approved' });
  const [tasks] = await pool.execute(taskQuery('WHERE t.id = ?'), [taskId]);
  return res.json({ task: normalizeTask(tasks[0], req.user) });
});

router.put('/:id/feedback/:userId', async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const revieweeUserId = z.coerce.number().int().positive().parse(req.params.userId);
  const input = feedbackSchema.parse(req.body);
  const connection = await pool.getConnection();
  let feedbackId;

  try {
    await connection.beginTransaction();
    const [taskRows] = await connection.execute(
      `SELECT t.title, t.team_leader_user_id AS teamLeaderUserId,
        t.archived_at AS archivedAt
       FROM tasks t WHERE t.id = ? FOR UPDATE`,
      [taskId],
    );
    const task = taskRows[0];
    if (!task) {
      const error = new Error('Task not found.');
      error.status = 404;
      throw error;
    }
    if (task.archivedAt) {
      const error = new Error('Restore the task before adding performance feedback.');
      error.status = 400;
      throw error;
    }
    if (req.user.role !== 'staff' || Number(task.teamLeaderUserId) !== Number(req.user.id)) {
      const error = new Error('Only the Staff member assigned as Team Leader can give performance feedback.');
      error.status = 403;
      throw error;
    }
    if (Number(revieweeUserId) === Number(req.user.id)) {
      const error = new Error('A Team Leader cannot review their own performance.');
      error.status = 400;
      throw error;
    }
    const [revieweeRows] = await connection.execute(
      `SELECT u.id, u.name FROM task_assignees ta
       JOIN users u ON u.id = ta.user_id
       WHERE ta.task_id = ? AND ta.user_id = ? AND u.role = 'staff'`,
      [taskId, revieweeUserId],
    );
    const reviewee = revieweeRows[0];
    if (!reviewee) {
      const error = new Error('Feedback can only be given to another Staff member assigned to this task.');
      error.status = 400;
      throw error;
    }

    const [result] = await connection.execute(
      `INSERT INTO task_performance_feedback
        (task_id, reviewer_user_id, reviewee_user_id, rating, comment)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), rating = VALUES(rating),
         comment = VALUES(comment), updated_at = CURRENT_TIMESTAMP`,
      [taskId, req.user.id, revieweeUserId, input.rating, input.comment],
    );
    feedbackId = result.insertId;
    await logActivity(req.user.id, 'task.performance_feedback_added', {
      taskId,
      revieweeUserId,
      rating: input.rating,
    }, connection);
    await createNotification({
      userId: revieweeUserId,
      type: 'task_performance_feedback',
      title: 'New performance feedback',
      message: task.title,
      taskId,
    }, connection);
    await connection.commit();

    broadcastEvent('tasks.changed', { taskId, action: 'performance_feedback_added' });
    return res.json({
      feedback: {
        id: feedbackId,
        taskId,
        reviewerUserId: req.user.id,
        revieweeUserId,
        rating: input.rating,
        comment: input.comment,
        reviewerName: req.user.name,
        revieweeName: reviewee.name,
        updatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

router.patch('/:id/archive', allowPermission('tasks.archive'), async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const { archived } = archiveSchema.parse(req.body);
  const [result] = await pool.execute(
    'UPDATE tasks SET archived_at = ?, archived_by = ? WHERE id = ?',
    [archived ? new Date() : null, archived ? req.user.id : null, taskId],
  );
  if (!result.affectedRows) return res.status(404).json({ message: 'Task not found.' });
  await logActivity(req.user.id, archived ? 'task.archived' : 'task.restored', { taskId });
  broadcastEvent('tasks.changed', { taskId, action: archived ? 'archived' : 'restored' });
  const [tasks] = await pool.execute(taskQuery('WHERE t.id = ?'), [taskId]);
  return res.json({ task: normalizeTask(tasks[0], req.user) });
});

router.post('/:id/notes', async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const { note } = noteSchema.parse(req.body);
  const connection = await pool.getConnection();
  let noteId;
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT t.title, t.created_by AS createdBy, t.archived_at AS archivedAt,
        EXISTS (SELECT 1 FROM task_assignees access_ta WHERE access_ta.task_id = t.id AND access_ta.user_id = ?) AS isAssigned
       FROM tasks t WHERE t.id = ? FOR UPDATE`,
      [req.user.id, taskId],
    );
    const task = rows[0];
    assertTaskAccess(task, req.user);
    if (task.archivedAt) {
      const error = new Error('Restore the task before adding notes.');
      error.status = 400;
      throw error;
    }
    const [assigneeRows] = await connection.execute(
      'SELECT user_id AS userId FROM task_assignees WHERE task_id = ?',
      [taskId],
    );

    const [result] = await connection.execute(
      'INSERT INTO task_notes (task_id, user_id, note) VALUES (?, ?, ?)',
      [taskId, req.user.id, note],
    );
    noteId = result.insertId;
    await logActivity(req.user.id, 'task.note_added', { taskId, noteId }, connection);
    const recipientIds = [...new Set([task.createdBy, ...assigneeRows.map((row) => row.userId)])]
      .filter((userId) => userId && Number(userId) !== Number(req.user.id));
    for (const recipientId of recipientIds) {
      await createNotification({
        userId: recipientId,
        type: 'task_note_added',
        title: 'New task note',
        message: task.title,
        taskId,
      }, connection);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  broadcastEvent('tasks.changed', { taskId, action: 'note_added' });
  return res.status(201).json({
    note: {
      id: noteId,
      taskId,
      userId: req.user.id,
      note,
      userName: req.user.name,
      userRole: req.user.role,
      createdAt: new Date().toISOString(),
    },
  });
});

router.delete('/:id', allowPermission('tasks.delete'), async (req, res) => {
  const taskId = z.coerce.number().int().positive().parse(req.params.id);
  const connection = await pool.getConnection();
  let attachmentPaths = [];
  try {
    await connection.beginTransaction();
    const [attachments] = await connection.execute(
      'SELECT storage_path AS storagePath FROM task_attachments WHERE task_id = ?',
      [taskId],
    );
    attachmentPaths = attachments.map((attachment) => attachment.storagePath);
    await connection.execute('DELETE FROM notifications WHERE task_id = ?', [taskId]);
    const [result] = await connection.execute('DELETE FROM tasks WHERE id = ?', [taskId]);
    if (!result.affectedRows) {
      const error = new Error('Task not found.');
      error.status = 404;
      throw error;
    }
    await logActivity(req.user.id, 'task.deleted', { taskId }, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  await Promise.all(attachmentPaths.map((storagePath) => removeAttachmentFile(storagePath)));
  await rm(attachmentPath(String(taskId)), { recursive: true, force: true }).catch(() => {});
  broadcastEvent('tasks.changed', { taskId, action: 'deleted' });
  return res.status(204).send();
});

export default router;

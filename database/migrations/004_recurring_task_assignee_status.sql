USE wye_task_platform;

ALTER TABLE task_assignees
  ADD COLUMN status ENUM('todo', 'in_progress', 'waiting', 'completed') NOT NULL DEFAULT 'todo' AFTER assigned_by,
  ADD COLUMN completed_at DATETIME NULL AFTER status,
  ADD KEY idx_task_assignees_user_status (user_id, status);

UPDATE task_assignees ta
JOIN tasks t ON t.id = ta.task_id
SET ta.status = t.status,
    ta.completed_at = CASE WHEN t.status = 'completed' THEN t.completed_at ELSE NULL END;

USE wye_task_platform;

ALTER TABLE tasks
  ADD COLUMN archived_at DATETIME NULL AFTER completed_at,
  ADD COLUMN archived_by BIGINT UNSIGNED NULL AFTER archived_at,
  ADD KEY idx_tasks_archived_at (archived_at),
  ADD CONSTRAINT fk_tasks_archived_by
    FOREIGN KEY (archived_by) REFERENCES users(id) ON DELETE SET NULL;

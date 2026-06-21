USE wye_task_platform;

ALTER TABLE tasks
  ADD COLUMN approval_status ENUM('pending', 'approved') NOT NULL DEFAULT 'approved' AFTER status,
  ADD COLUMN approved_by BIGINT UNSIGNED NULL AFTER archived_by,
  ADD COLUMN approved_at DATETIME NULL AFTER approved_by,
  ADD KEY idx_tasks_approval_status (approval_status),
  ADD KEY idx_tasks_approved_by (approved_by),
  ADD CONSTRAINT fk_tasks_approved_by
    FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL;

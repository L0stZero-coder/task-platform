USE wye_task_platform;

CREATE TABLE recurring_task_schedules (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(160) NOT NULL,
  description TEXT NULL,
  priority ENUM('low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'medium',
  assigned_user_id BIGINT UNSIGNED NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  frequency ENUM('daily', 'weekly') NOT NULL,
  due_after_hours SMALLINT UNSIGNED NOT NULL DEFAULT 8,
  next_run_at DATETIME NOT NULL,
  last_run_at DATETIME NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_recurring_next_run (is_active, next_run_at),
  KEY idx_recurring_assignee (assigned_user_id),
  CONSTRAINT fk_recurring_assignee FOREIGN KEY (assigned_user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_recurring_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
);

ALTER TABLE tasks
  ADD COLUMN recurring_schedule_id BIGINT UNSIGNED NULL AFTER archived_by,
  ADD COLUMN scheduled_for DATETIME NULL AFTER recurring_schedule_id,
  ADD UNIQUE KEY uq_tasks_recurring_occurrence (recurring_schedule_id, scheduled_for),
  ADD KEY idx_tasks_recurring_schedule (recurring_schedule_id),
  ADD CONSTRAINT fk_tasks_recurring_schedule
    FOREIGN KEY (recurring_schedule_id) REFERENCES recurring_task_schedules(id) ON DELETE SET NULL;

CREATE TABLE notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  type VARCHAR(50) NOT NULL,
  title VARCHAR(160) NOT NULL,
  message VARCHAR(500) NOT NULL,
  task_id BIGINT UNSIGNED NULL,
  schedule_id BIGINT UNSIGNED NULL,
  dedupe_key VARCHAR(190) NULL,
  read_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_notifications_dedupe (dedupe_key),
  KEY idx_notifications_user_read (user_id, read_at, created_at),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_notifications_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL,
  CONSTRAINT fk_notifications_schedule FOREIGN KEY (schedule_id) REFERENCES recurring_task_schedules(id) ON DELETE SET NULL
);

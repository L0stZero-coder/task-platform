USE wye_task_platform;

CREATE TABLE task_assignees (
  task_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  assigned_by BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (task_id, user_id),
  KEY idx_task_assignees_user (user_id),
  CONSTRAINT fk_task_assignees_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  CONSTRAINT fk_task_assignees_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_task_assignees_actor FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE RESTRICT
);

INSERT IGNORE INTO task_assignees (task_id, user_id, assigned_by, assigned_at)
SELECT id, assigned_user_id, created_by, created_at
FROM tasks
WHERE assigned_user_id IS NOT NULL;

CREATE TABLE recurring_task_assignees (
  schedule_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  assigned_by BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (schedule_id, user_id),
  KEY idx_recurring_assignees_user (user_id),
  CONSTRAINT fk_recurring_assignees_schedule FOREIGN KEY (schedule_id) REFERENCES recurring_task_schedules(id) ON DELETE CASCADE,
  CONSTRAINT fk_recurring_assignees_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_recurring_assignees_actor FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE RESTRICT
);

INSERT IGNORE INTO recurring_task_assignees (schedule_id, user_id, assigned_by, assigned_at)
SELECT id, assigned_user_id, created_by, created_at
FROM recurring_task_schedules
WHERE assigned_user_id IS NOT NULL;

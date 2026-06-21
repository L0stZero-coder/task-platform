USE wye_task_platform;

ALTER TABLE tasks
  ADD COLUMN team_leader_user_id BIGINT UNSIGNED NULL AFTER assigned_user_id,
  ADD KEY idx_tasks_team_leader (team_leader_user_id),
  ADD CONSTRAINT fk_tasks_team_leader
    FOREIGN KEY (team_leader_user_id) REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE task_performance_feedback (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_id BIGINT UNSIGNED NOT NULL,
  reviewer_user_id BIGINT UNSIGNED NOT NULL,
  reviewee_user_id BIGINT UNSIGNED NOT NULL,
  rating TINYINT UNSIGNED NOT NULL,
  comment TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_task_feedback_reviewer_reviewee (task_id, reviewer_user_id, reviewee_user_id),
  KEY idx_task_feedback_reviewee (reviewee_user_id, created_at),
  CONSTRAINT fk_task_feedback_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  CONSTRAINT fk_task_feedback_reviewer FOREIGN KEY (reviewer_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_task_feedback_reviewee FOREIGN KEY (reviewee_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_task_feedback_rating CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT chk_task_feedback_people CHECK (reviewer_user_id <> reviewee_user_id)
);

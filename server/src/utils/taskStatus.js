export async function recalculateTaskStatus(connection, taskId) {
  const [assignmentRows] = await connection.execute(
    `SELECT COUNT(*) AS total,
      SUM(status = 'completed') AS completed,
      SUM(status = 'in_progress') AS inProgress,
      SUM(status = 'waiting') AS waiting
     FROM task_assignees WHERE task_id = ?`,
    [taskId],
  );
  const counts = assignmentRows[0];
  const total = Number(counts.total);
  if (!total) {
    const [taskRows] = await connection.execute('SELECT status FROM tasks WHERE id = ?', [taskId]);
    return taskRows[0]?.status || null;
  }

  let status = 'todo';
  if (Number(counts.completed) === total) status = 'completed';
  else if (Number(counts.inProgress) > 0) status = 'in_progress';
  else if (Number(counts.waiting) > 0) status = 'waiting';
  else if (Number(counts.completed) > 0) status = 'in_progress';

  await connection.execute(
    `UPDATE tasks SET status = ?,
      completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, CURRENT_TIMESTAMP) ELSE NULL END
     WHERE id = ?`,
    [status, status, taskId],
  );
  return status;
}

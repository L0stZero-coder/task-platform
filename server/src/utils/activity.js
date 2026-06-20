import { pool } from '../config/database.js';

export async function logActivity(userId, action, details = null, connection = pool) {
  await connection.execute(
    'INSERT INTO activity_logs (user_id, action, details) VALUES (?, ?, ?)',
    [userId, action, details ? JSON.stringify(details) : null],
  );
}

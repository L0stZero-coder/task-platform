import bcrypt from 'bcryptjs';
import { pool } from '../config/database.js';

const name = process.env.ADMIN_NAME || 'Warehouse Administrator';
const username = process.env.ADMIN_USERNAME || 'admin';
const password = process.env.ADMIN_PASSWORD;

if (!password || password.length < 8) {
  console.error('ADMIN_PASSWORD must contain at least 8 characters.');
  process.exitCode = 1;
} else {
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    await pool.execute(
      `INSERT INTO users (name, username, password_hash, role)
       VALUES (?, ?, ?, 'admin')
       ON DUPLICATE KEY UPDATE name = VALUES(name), password_hash = VALUES(password_hash), role = 'admin', is_active = TRUE`,
      [name, username, passwordHash],
    );
    console.log(`Administrator '${username}' is ready.`);
  } catch (error) {
    console.error('Could not seed administrator:', error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

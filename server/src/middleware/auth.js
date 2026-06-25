import jwt from 'jsonwebtoken';
import { pool } from '../config/database.js';
import { getRolePermissions, hasPermission } from '../utils/permissions.js';

export async function authenticate(req, res, next) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ message: 'Authentication required.' });
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: 'Your session is invalid or has expired.' });
  }

  const [rows] = await pool.execute(
    'SELECT id, name, username, role FROM users WHERE id = ? AND is_active = TRUE LIMIT 1',
    [payload.id],
  );
  if (!rows[0]) {
    return res.status(401).json({ message: 'Your account is inactive or no longer exists.' });
  }
  req.user = {
    ...rows[0],
    permissions: await getRolePermissions(rows[0].role),
  };
  return next();
}

export function allowRoles(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}

export function allowPermission(permission) {
  return (req, res, next) => {
    if (!hasPermission(req.user, permission)) {
      return res.status(403).json({ message: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}

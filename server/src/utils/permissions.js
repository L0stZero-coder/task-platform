import { pool } from '../config/database.js';

export const permissionCatalog = [
  { key: 'dashboard.view', label: 'View dashboard', description: 'Open the executive operations dashboard.' },
  { key: 'tasks.create', label: 'Create tasks', description: 'Create new warehouse tasks.' },
  { key: 'tasks.edit', label: 'Edit task details', description: 'Edit title, priority, assignees, due date, and Team Leader.' },
  { key: 'tasks.approve', label: 'Approve Staff tasks', description: 'Approve Staff-created tasks for reports and CSV exports.' },
  { key: 'tasks.archive', label: 'Archive tasks', description: 'Archive and restore tasks.' },
  { key: 'tasks.delete', label: 'Delete tasks', description: 'Permanently remove tasks and related records.' },
  { key: 'reports.view', label: 'View reports', description: 'Open reports and export CSV files.' },
  { key: 'recurring.manage', label: 'Manage recurring tasks', description: 'Create, edit, pause, and run recurring schedules.' },
  { key: 'team.view', label: 'View team', description: 'See account lists and staff roles.' },
  { key: 'team.manage', label: 'Manage accounts', description: 'Create, edit, deactivate, and reset non-admin accounts.' },
  { key: 'audit.view', label: 'View audit log', description: 'Open the central activity and accountability log.' },
  { key: 'settings.manage', label: 'Manage settings', description: 'Change workspace settings and role permissions.' },
];

const permissionKeys = permissionCatalog.map((permission) => permission.key);

export const defaultRolePermissions = {
  admin: Object.fromEntries(permissionKeys.map((key) => [key, true])),
  manager: {
    'dashboard.view': true,
    'tasks.create': true,
    'tasks.edit': true,
    'tasks.approve': true,
    'tasks.archive': false,
    'tasks.delete': true,
    'reports.view': true,
    'recurring.manage': true,
    'team.view': true,
    'team.manage': false,
    'audit.view': false,
    'settings.manage': false,
  },
  staff: {
    'dashboard.view': true,
    'tasks.create': true,
    'tasks.edit': false,
    'tasks.approve': false,
    'tasks.archive': false,
    'tasks.delete': false,
    'reports.view': false,
    'recurring.manage': false,
    'team.view': false,
    'team.manage': false,
    'audit.view': false,
    'settings.manage': false,
  },
};

export function isKnownPermission(key) {
  return permissionKeys.includes(key);
}

export function canEditRolePermission(role, key) {
  return role !== 'admin' && key !== 'settings.manage' && isKnownPermission(key);
}

function normalizePermissions(role, rows = []) {
  const defaults = { ...(defaultRolePermissions[role] || {}) };
  for (const key of permissionKeys) defaults[key] = Boolean(defaults[key]);
  if (role === 'admin') return defaultRolePermissions.admin;

  for (const row of rows) {
    if (isKnownPermission(row.permission_key)) defaults[row.permission_key] = Boolean(row.enabled);
  }
  defaults['settings.manage'] = false;
  return defaults;
}

export async function getRolePermissions(role, connection = pool) {
  if (role === 'admin') return defaultRolePermissions.admin;
  try {
    const [rows] = await connection.execute(
      'SELECT permission_key, enabled FROM role_permissions WHERE role = ?',
      [role],
    );
    return normalizePermissions(role, rows);
  } catch (error) {
    if (error.code === 'ER_NO_SUCH_TABLE') return normalizePermissions(role);
    throw error;
  }
}

export async function getAllRolePermissions(connection = pool) {
  const roles = ['admin', 'manager', 'staff'];
  const entries = await Promise.all(roles.map(async (role) => [role, await getRolePermissions(role, connection)]));
  return Object.fromEntries(entries);
}

export function hasPermission(user, permission) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return Boolean(user.permissions?.[permission]);
}

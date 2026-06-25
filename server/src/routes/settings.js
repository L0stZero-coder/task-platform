import { Router } from 'express';
import { z } from 'zod';
import { allowRoles } from '../middleware/auth.js';
import { pool } from '../config/database.js';
import { logActivity } from '../utils/activity.js';
import {
  canEditRolePermission,
  getAllRolePermissions,
  permissionCatalog,
} from '../utils/permissions.js';

const router = Router();

const defaultWorkspace = {
  organizationName: 'Unitrix',
  warehouseName: 'Main Warehouse',
  presentationMessage: 'A live operations workspace for accountable warehouse task management.',
};

const workspaceSchema = z.object({
  organizationName: z.string().trim().min(2).max(80),
  warehouseName: z.string().trim().min(2).max(100),
  presentationMessage: z.string().trim().max(240).optional().default(''),
});

const updateSchema = z.object({
  workspace: workspaceSchema.optional(),
  rolePermissions: z.record(z.string(), z.record(z.string(), z.boolean())).optional(),
}).refine((value) => value.workspace || value.rolePermissions, {
  message: 'Provide workspace settings or role permissions to update.',
});

router.use(allowRoles('admin'));

async function getWorkspaceSettings(connection = pool) {
  try {
    const [rows] = await connection.execute(
      "SELECT value_json AS valueJson FROM app_settings WHERE setting_key = 'workspace' LIMIT 1",
    );
    if (!rows[0]) return defaultWorkspace;
    const value = typeof rows[0].valueJson === 'string' ? JSON.parse(rows[0].valueJson) : rows[0].valueJson;
    return { ...defaultWorkspace, ...value };
  } catch (error) {
    if (error.code === 'ER_NO_SUCH_TABLE') return defaultWorkspace;
    throw error;
  }
}

async function settingsPayload(connection = pool) {
  return {
    workspace: await getWorkspaceSettings(connection),
    permissionCatalog,
    rolePermissions: await getAllRolePermissions(connection),
  };
}

router.get('/', async (req, res) => {
  res.json(await settingsPayload());
});

router.patch('/', async (req, res) => {
  const input = updateSchema.parse(req.body);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    if (input.workspace) {
      await connection.execute(
        `INSERT INTO app_settings (setting_key, value_json, updated_by)
         VALUES ('workspace', ?, ?)
         ON DUPLICATE KEY UPDATE value_json = VALUES(value_json),
           updated_by = VALUES(updated_by), updated_at = CURRENT_TIMESTAMP`,
        [JSON.stringify(input.workspace), req.user.id],
      );
    }

    if (input.rolePermissions) {
      for (const [role, permissions] of Object.entries(input.rolePermissions)) {
        if (!['manager', 'staff'].includes(role)) continue;
        for (const [permissionKey, enabled] of Object.entries(permissions)) {
          if (!canEditRolePermission(role, permissionKey)) continue;
          await connection.execute(
            `INSERT INTO role_permissions (role, permission_key, enabled, updated_by)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE enabled = VALUES(enabled),
               updated_by = VALUES(updated_by), updated_at = CURRENT_TIMESTAMP`,
            [role, permissionKey, enabled, req.user.id],
          );
        }
      }
    }

    await logActivity(req.user.id, 'settings.updated', {
      workspace: Boolean(input.workspace),
      roles: input.rolePermissions ? Object.keys(input.rolePermissions) : [],
    }, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  res.json(await settingsPayload());
});

export default router;

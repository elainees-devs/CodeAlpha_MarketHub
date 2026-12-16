import { prisma, ApiError } from "../utils";
import {
  CreatePermissionInput,
  UpdatePermissionInput,
} from "../schemas";
import {
  mapPermission,
  mapPermissionResponse,
  PermissionEntity,
} from "../mappers";
import { auditLogService } from "./auditLog.service";
import { PERMISSIONS, Permission } from "../utils/constants";
import { logPermissionAudit } from "../utils/permissionAudit";
import { permissionCache } from "../utils/permissionCache";
import { getPermissionPreset, listPermissionPresets } from "../utils/permissionPresets";

class PermissionService {
  // =====================================================
  // GET ALL PERMISSIONS (PAGINATED)
  // =====================================================
  async getAllPermissions(
    page = 1,
    limit = 10
  ): Promise<{
    data: ReturnType<typeof mapPermissionResponse>[];
    meta: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }> {
    const skip = (page - 1) * limit;

    const [permissions, total] = await Promise.all([
      prisma.permissions.findMany({
        orderBy: { created_at: "desc" },
        skip,
        take: limit,
      }),
      prisma.permissions.count(),
    ]);

    return {
      data: permissions.map((p: PermissionEntity) =>
        mapPermissionResponse(p)
      ),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  // =====================================================
  // GET PERMISSION BY ID
  // =====================================================
  async getPermissionById(id: number) {
    const permission = await prisma.permissions.findUnique({
      where: { id },
    });

    if (!permission) {
      throw new ApiError(404, "Permission not found");
    }

    return mapPermission(permission as PermissionEntity);
  }

  // =====================================================
  // CREATE PERMISSION
  // =====================================================
  async createPermission(
    data: CreatePermissionInput,
    changed_by?: number,
    session_id?: string
  ) {
    const permission = await prisma.permissions.create({
      data: {
        name: data.name,
        description: data.description ?? null,
      },
    });

    await auditLogService.createAuditLog({
      table_name: "permissions",
      record_id: permission.id,
      action: "CREATE",
      changed_by,
      session_id,
      old_data: null,
      new_data: permission,
    });

    return mapPermission(permission as PermissionEntity);
  }

  // =====================================================
  // UPDATE PERMISSION
  // =====================================================
  async updatePermission(
    id: number,
    data: UpdatePermissionInput,
    changed_by?: number,
    session_id?: string
  ) {
    const exists = await prisma.permissions.findUnique({
      where: { id },
    });

    if (!exists) {
      throw new ApiError(404, "Permission not found");
    }

    const permission = await prisma.permissions.update({
      where: { id },
      data,
    });

    await auditLogService.createAuditLog({
      table_name: "permissions",
      record_id: id,
      action: "UPDATE",
      changed_by,
      session_id,
      old_data: exists,
      new_data: permission,
    });

    return mapPermission(permission as PermissionEntity);
  }

  // =====================================================
  // DELETE PERMISSION
  // =====================================================
  async deletePermission(
    id: number,
    changed_by?: number,
    session_id?: string
  ): Promise<void> {
    const exists = await prisma.permissions.findUnique({
      where: { id },
    });

    if (!exists) {
      throw new ApiError(404, "Permission not found");
    }

    await prisma.permissions.delete({
      where: { id },
    });

    await auditLogService.createAuditLog({
      table_name: "permissions",
      record_id: id,
      action: "DELETE",
      changed_by,
      session_id,
      old_data: exists,
      new_data: null,
    });
  }

  async grantPermissionToUser(
    userId: number,
    permissionName: Permission,
    changed_by?: number,
    session_id?: string,
    opts?: { reason?: string; expiresAt?: string }
  ) {
    const user = await prisma.users.findUnique({ where: { id: userId } });
    if (!user) throw new ApiError(404, "User not found");

    const permission = await prisma.permissions.findUnique({
      where: { name: permissionName },
    });
    if (!permission) throw new ApiError(404, "Permission not found");

    const existing = await prisma.user_permissions.findUnique({
      where: {
        user_id_permission_id: {
          user_id: userId,
          permission_id: permission.id,
        },
      },
    });
    if (existing) {
      // idempotent grant
      return existing;
    }

    const expiresAt = opts?.expiresAt ? new Date(opts.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      throw new ApiError(400, "Invalid expiresAt timestamp");
    }

    const result = await prisma.user_permissions.create({
      data: {
        user_id: userId,
        permission_id: permission.id,
        expires_at: expiresAt,
        reason: opts?.reason ?? null,
        granted_by: changed_by ?? null,
      },
    });

    try {
      await auditLogService.createAuditLog({
        table_name: "user_permissions",
        record_id: userId,
        action: "CREATE",
        changed_by,
        session_id: session_id ?? "permission-service",
        old_data: null,
        new_data: { ...result, permission: permissionName, reason: opts?.reason ?? null, expires_at: opts?.expiresAt ?? null },
      });
    } catch (error) {
      console.warn("Permission grant audit log failed", error);
    }
    permissionCache.invalidate(userId);
    await logPermissionAudit({
      timestamp: new Date(),
      userId: changed_by,
      action: "GRANT",
      resourceType: "USER_PERMISSION",
      resourceId: permission.id,
      targetUserId: userId,
      permission: permissionName,
      reason: opts?.reason,
      status: "SUCCESS",
      details: { expiresAt: opts?.expiresAt ?? null },
    });

    return result;
  }

  async revokePermissionFromUser(
    userId: number,
    permissionName: Permission,
    changed_by?: number,
    session_id?: string
  ): Promise<number> {
    const user = await prisma.users.findUnique({ where: { id: userId } });
    if (!user) throw new ApiError(404, "User not found");

    const permission = await prisma.permissions.findUnique({
      where: { name: permissionName },
    });
    if (!permission) throw new ApiError(404, "Permission not found");

    const result = await prisma.user_permissions.deleteMany({
      where: { user_id: userId, permission_id: permission.id },
    });
    if (result.count === 0) {
      throw new ApiError(404, "Permission not granted");
    }

    try {
      await auditLogService.createAuditLog({
        table_name: "user_permissions",
        record_id: userId,
        action: "DELETE",
        changed_by,
        session_id: session_id ?? "permission-service",
        old_data: { user_id: userId, permission_id: permission.id, permission: permissionName },
        new_data: null,
      });
    } catch (error) {
      console.warn("Permission revoke audit log failed", error);
    }
    permissionCache.invalidate(userId);
    await logPermissionAudit({
      timestamp: new Date(),
      userId: changed_by,
      action: "REVOKE",
      resourceType: "USER_PERMISSION",
      resourceId: permission.id,
      targetUserId: userId,
      permission: permissionName,
      status: "SUCCESS",
    });

    return result.count;
  }

  async getUserDirectPermissions(userId: number): Promise<string[]> {
    const user = await prisma.users.findUnique({ where: { id: userId } });
    if (!user) throw new ApiError(404, "User not found");

    const grants = await prisma.user_permissions.findMany({
      where: { user_id: userId },
      include: { permissions: true },
    });

    return grants.map((grant: any) => grant.permissions.name);
  }

  async getUserEffectivePermissions(userId: number) {
    const user = await prisma.users.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) throw new ApiError(404, "User not found");

    const roleRows = await prisma.user_roles.findMany({
      where: { user_id: userId },
      include: { roles: { include: { role_permissions: { include: { permissions: true } } } } },
    });
    const direct = await prisma.user_permissions.findMany({
      where: { user_id: userId },
      include: { permissions: true },
    });

    const detailsMap = new Map<string, { permission: string; grantedBy: string; expiresAt: string | null; createdAt: string | null }>();
    const now = new Date();
    for (const ur of roleRows as any[]) {
      const roleName = ur.roles?.name ?? "ROLE";
      for (const rp of ur.roles?.role_permissions ?? []) {
        const name = rp.permissions?.name;
        if (!name) continue;
        if (rp.expires_at && new Date(rp.expires_at) <= now) continue;
        if (!detailsMap.has(name)) {
          detailsMap.set(name, {
            permission: name,
            grantedBy: `ROLE:${roleName}`,
            expiresAt: rp.expires_at?.toISOString?.() ?? null,
            createdAt: rp.created_at?.toISOString?.() ?? rp.permissions?.created_at?.toISOString?.() ?? null,
          });
        }
      }
    }
    for (const up of direct as any[]) {
      const name = up.permissions?.name;
      if (!name) continue;
      if (up.expires_at && new Date(up.expires_at) <= now) continue;
      detailsMap.set(name, {
        permission: name,
        grantedBy: "DIRECT",
        expiresAt: up.expires_at?.toISOString?.() ?? null,
        createdAt: up.created_at?.toISOString?.() ?? up.permissions?.created_at?.toISOString?.() ?? null,
      });
    }
    const permissions = Array.from(detailsMap.keys()).sort();
    return {
      userId,
      permissions,
      permissionDetails: Array.from(detailsMap.values()).sort((a, b) => a.permission.localeCompare(b.permission)),
      totalPermissions: permissions.length,
    };
  }

  async getRolePermissions(roleId: number) {
    const role = await prisma.roles.findUnique({ where: { id: roleId } });
    if (!role) throw new ApiError(404, "Role not found");
    const rows = await prisma.role_permissions.findMany({
      where: { role_id: roleId },
      include: { permissions: true },
    });
    const permissions = rows.map((r: any) => r.permissions.name).sort();
    return { roleId, roleName: role.name, permissions, total: permissions.length };
  }

  async grantPermissionToRole(roleId: number, permissionName: Permission, changed_by?: number, session_id?: string, opts?: { expiresAt?: string; reason?: string }) {
    const role = await prisma.roles.findUnique({ where: { id: roleId } });
    if (!role) throw new ApiError(404, "Role not found");
    const permission = await prisma.permissions.findUnique({ where: { name: permissionName } });
    if (!permission) throw new ApiError(404, "Permission not found");
    const existing = await prisma.role_permissions.findUnique({
      where: { role_id_permission_id: { role_id: roleId, permission_id: permission.id } },
    });
    if (existing) return existing;
    const expiresAt = opts?.expiresAt ? new Date(opts.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      throw new ApiError(400, "Invalid expiresAt timestamp");
    }
    const result = await prisma.role_permissions.create({
      data: {
        role_id: roleId,
        permission_id: permission.id,
        expires_at: expiresAt,
        reason: opts?.reason ?? null,
        granted_by: changed_by ?? null,
      },
    });
    await auditLogService.createAuditLog({
      table_name: "role_permissions",
      record_id: roleId,
      action: "CREATE",
      changed_by,
      session_id,
      old_data: null,
      new_data: { role_id: roleId, permission_id: permission.id, permission: permissionName },
    });
    await this.invalidateUsersForRole(roleId);
    await logPermissionAudit({
      timestamp: new Date(),
      userId: changed_by,
      action: "GRANT",
      resourceType: "ROLE_PERMISSION",
      resourceId: permission.id,
      targetRoleId: roleId,
      permission: permissionName,
      status: "SUCCESS",
    });
    return result;
  }

  async revokePermissionFromRole(roleId: number, permissionName: Permission, changed_by?: number, session_id?: string) {
    const role = await prisma.roles.findUnique({ where: { id: roleId } });
    if (!role) throw new ApiError(404, "Role not found");
    const permission = await prisma.permissions.findUnique({ where: { name: permissionName } });
    if (!permission) throw new ApiError(404, "Permission not found");
    const result = await prisma.role_permissions.deleteMany({ where: { role_id: roleId, permission_id: permission.id } });
    if (result.count === 0) throw new ApiError(404, "Permission not granted to role");
    await auditLogService.createAuditLog({
      table_name: "role_permissions",
      record_id: roleId,
      action: "DELETE",
      changed_by,
      session_id,
      old_data: { role_id: roleId, permission_id: permission.id, permission: permissionName },
      new_data: null,
    });
    await this.invalidateUsersForRole(roleId);
    await logPermissionAudit({
      timestamp: new Date(),
      userId: changed_by,
      action: "REVOKE",
      resourceType: "ROLE_PERMISSION",
      resourceId: permission.id,
      targetRoleId: roleId,
      permission: permissionName,
      status: "SUCCESS",
    });
    return result.count;
  }

  async replaceRolePermissions(roleId: number, permissionNames: Permission[], changed_by?: number, session_id?: string) {
    const role = await prisma.roles.findUnique({ where: { id: roleId } });
    if (!role) throw new ApiError(404, "Role not found");

    const unique = Array.from(new Set(permissionNames));
    const perms = await prisma.permissions.findMany({ where: { name: { in: unique as any } } });
    if (perms.length !== unique.length) {
      const found = new Set(perms.map((p) => p.name));
      const missing = unique.filter((p) => !found.has(p));
      throw new ApiError(400, `Invalid permission(s): ${missing.join(", ")}`);
    }

    const existing = await prisma.role_permissions.findMany({ where: { role_id: roleId }, include: { permissions: true } });
    const existingNames = new Set(existing.map((e: any) => e.permissions.name));
    const nextNames = new Set(unique);

    const toAdd = perms.filter((p) => !existingNames.has(p.name));
    const toRemove = existing.filter((e: any) => !nextNames.has(e.permissions.name));

    await prisma.$transaction(async (tx) => {
      if (toRemove.length > 0) {
        await tx.role_permissions.deleteMany({
          where: { role_id: roleId, permission_id: { in: toRemove.map((r: any) => r.permission_id) } },
        });
      }
      if (toAdd.length > 0) {
        await tx.role_permissions.createMany({
          data: toAdd.map((p) => ({ role_id: roleId, permission_id: p.id })),
          skipDuplicates: true,
        });
      }
    });

    await auditLogService.createAuditLog({
      table_name: "role_permissions",
      record_id: roleId,
      action: "UPDATE",
      changed_by,
      session_id,
      old_data: { permissions: Array.from(existingNames) },
      new_data: { permissions: unique },
    });
    await this.invalidateUsersForRole(roleId);

    return {
      roleId,
      permissionsAdded: toAdd.map((p) => p.name),
      permissionsRemoved: toRemove.map((r: any) => r.permissions.name),
      current: unique.sort(),
    };
  }

  private async invalidateUsersForRole(roleId: number): Promise<void> {
    const assignments = await prisma.user_roles.findMany({
      where: { role_id: roleId },
      select: { user_id: true },
    });
    assignments.forEach((assignment) => permissionCache.invalidate(assignment.user_id));
  }

  async applyRolePreset(roleId: number, presetName: string, changed_by?: number, session_id?: string) {
    const preset = getPermissionPreset(presetName);
    if (!preset) throw new ApiError(400, `Unknown permission preset: ${presetName}`);
    const result = await this.replaceRolePermissions(roleId, preset.permissions as Permission[], changed_by, session_id);
    await this.invalidateUsersForRole(roleId);
    return { success: true, message: "Preset applied", preset: presetName, ...result };
  }

  async applyUserPreset(userId: number, presetName: string, expiresAt?: string, changed_by?: number, session_id?: string) {
    const preset = getPermissionPreset(presetName);
    if (!preset) throw new ApiError(400, `Unknown permission preset: ${presetName}`);
    if (expiresAt) {
      const date = new Date(expiresAt);
      if (Number.isNaN(date.getTime()) || date <= new Date()) {
        throw new ApiError(400, "expiresAt must be a valid future timestamp");
      }
    }

    for (const permission of preset.permissions) {
      await this.grantPermissionToUser(userId, permission, changed_by, session_id, { expiresAt });
    }
    permissionCache.invalidate(userId);
    return {
      success: true,
      message: "Preset applied",
      preset: presetName,
      permissions: preset.permissions,
      expiresAt: expiresAt ?? null,
    };
  }

  async cleanupExpiredPermissions() {
    const now = new Date();
    const [users, roles] = await Promise.all([
      prisma.user_permissions.deleteMany({ where: { expires_at: { not: null, lt: now } } }),
      prisma.role_permissions.deleteMany({ where: { expires_at: { not: null, lt: now } } }),
    ]);
    permissionCache.clear();
    return { deletedUserPermissions: users.count, deletedRolePermissions: roles.count };
  }

  listPresets() {
    return listPermissionPresets();
  }

  isValidPermission(permissionName: string): permissionName is Permission {
    return (PERMISSIONS as readonly string[]).includes(permissionName);
  }

  async listAllPermissions(): Promise<string[]> {
    return [...PERMISSIONS];
  }
}

export const permissionService = new PermissionService();

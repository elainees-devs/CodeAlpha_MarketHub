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
    session_id?: string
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
    if (existing) throw new ApiError(409, "Permission already granted");

    const result = await prisma.user_permissions.create({
      data: { user_id: userId, permission_id: permission.id },
    });

    if (changed_by || session_id) {
      await auditLogService.createAuditLog({
        table_name: "user_permissions",
        record_id: userId,
        action: "CREATE",
        changed_by,
        session_id,
        old_data: null,
        new_data: result,
      });
    }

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

    if (changed_by || session_id) {
      await auditLogService.createAuditLog({
        table_name: "user_permissions",
        record_id: userId,
        action: "DELETE",
        changed_by,
        session_id,
        old_data: { user_id: userId, permission_id: permission.id },
        new_data: null,
      });
    }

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

  isValidPermission(permissionName: string): permissionName is Permission {
    return (PERMISSIONS as readonly string[]).includes(permissionName);
  }

  async listAllPermissions(): Promise<string[]> {
    return [...PERMISSIONS];
  }
}

export const permissionService = new PermissionService();
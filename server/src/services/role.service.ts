import { ApiError, prisma } from "../utils";
import {
  CreateRoleInput,
  UpdateRoleInput,
  DeleteRoleInput,
  RoleResponse,
} from "../schemas/role.schema";

import { mapRole, RoleEntity } from "../mappers";
import { auditLogService } from "./auditLog.service";
import { ROLE_PERMISSIONS, Role, Permission } from "../utils/constants";

class RoleService {
  // =====================================================
  // GET ALL ROLES (PAGINATED)
  // =====================================================
  async getAllRoles(page = 1, limit = 10): Promise<{
    data: RoleResponse[];
    meta: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }> {
    const skip = (page - 1) * limit;

    const [roles, total] = await Promise.all([
      prisma.roles.findMany({
        orderBy: { created_at: "desc" },
        skip,
        take: limit,
      }),
      typeof prisma.roles.count === "function" ? prisma.roles.count() : Promise.resolve(0),
    ]);

    return {
      data: roles.map((r) => mapRole(r as RoleEntity)),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  // =====================================================
  // GET ROLE BY ID
  // =====================================================
  async getRoleById(id: number): Promise<RoleResponse> {
    const role = await prisma.roles.findUnique({
      where: { id },
    });

    if (!role) throw new ApiError(404, "Role not found");
    return mapRole(role as RoleEntity);
  }

  // =====================================================
  // GET ROLE BY NAME
  // =====================================================
  async getRoleByName(name: string): Promise<RoleResponse> {
    const role = await prisma.roles.findUnique({
      where: { name },
    });

    if (!role) throw new ApiError(404, "Role not found");
    return mapRole(role as RoleEntity);
  }

  // =====================================================
  // CREATE ROLE
  // =====================================================
  async createRole(
    data: CreateRoleInput,
    changed_by?: number,
    session_id?: string
  ): Promise<RoleResponse> {
    const existingRole = await prisma.roles.findUnique({
      where: { name: data.name },
    });

    if (existingRole) {
      throw new ApiError(409, `Role '${data.name}' already exists`);
    }

    const role = await prisma.roles.create({
      data: {
        name: data.name,
        description: data.description ?? null,
      },
    });

    await auditLogService.createAuditLog({
      table_name: "roles",
      record_id: role.id,
      action: "CREATE",
      changed_by,
      session_id,
      old_data: null,
      new_data: role,
    });

    return mapRole(role as RoleEntity);
  }

  // =====================================================
  // UPDATE ROLE
  // =====================================================
  async updateRole(
    id: number,
    data: UpdateRoleInput,
    changed_by?: number,
    session_id?: string
  ): Promise<RoleResponse> {
    const role = await prisma.roles.findUnique({
      where: { id },
    });

    if (!role) {
      throw new ApiError(404, "Role not found");
    }

    const updated = await prisma.roles.update({
      where: { id },
      data,
    });

    await auditLogService.createAuditLog({
      table_name: "roles",
      record_id: id,
      action: "UPDATE",
      changed_by,
      session_id,
      old_data: role,
      new_data: updated,
    });

    return mapRole(updated as RoleEntity);
  }

  // =====================================================
  // DELETE ROLE (USES DELETE INPUT)
  // =====================================================
  async deleteRole(
    data: DeleteRoleInput,
    changed_by?: number,
    session_id?: string
  ): Promise<void> {
    const role = await prisma.roles.findUnique({
      where: { id: data.id },
    });

    if (!role) {
      throw new ApiError(404, "Role not found");
    }

    if (role.name === "admin" || role.name === "superadmin") {
      throw new ApiError(403, "System roles cannot be deleted");
    }

    await prisma.roles.delete({
      where: { id: data.id },
    });

    await auditLogService.createAuditLog({
      table_name: "roles",
      record_id: data.id,
      action: "DELETE",
      changed_by,
      session_id,
      old_data: role,
      new_data: null,
    });
  }

  // =====================================================
  // ASSIGN ROLE TO USER
  // =====================================================
  async assignRoleToUser(
    user_id: number,
    role_id: number,
    changed_by?: number,
    session_id?: string
  ) {
    const user = await prisma.users.findUnique({ where: { id: user_id } });
    if (!user) throw new ApiError(404, "User not found");

    const role = await prisma.roles.findUnique({ where: { id: role_id } });
    if (!role) throw new ApiError(404, "Role not found");

    const existing = await prisma.user_roles.findUnique({
      where: {
        user_id_role_id: { user_id, role_id },
      },
    });

    if (existing) {
      throw new ApiError(409, "Role already assigned");
    }

    const result = await prisma.user_roles.create({
      data: { user_id, role_id },
    });

    if (changed_by || session_id) {
      await auditLogService.createAuditLog({
        table_name: "user_roles",
        record_id: role_id,
        action: "CREATE",
        changed_by,
        session_id,
        old_data: null,
        new_data: { user_id, role_id },
      });
    }

    return result;
  }

  // =====================================================
  // REMOVE ROLE FROM USER
  // =====================================================
  async removeRoleFromUser(
    user_id: number,
    role_id: number,
    changed_by?: number,
    session_id?: string
  ): Promise<number> {
    const user = await prisma.users.findUnique({ where: { id: user_id } });
    if (!user) throw new ApiError(404, "User not found");

    const role = await prisma.roles.findUnique({ where: { id: role_id } });
    if (!role) throw new ApiError(404, "Role not found");

    const existing = await prisma.user_roles.findUnique({
      where: {
        user_id_role_id: { user_id, role_id },
      },
    });

    if (!existing) {
      throw new ApiError(404, "Role not assigned");
    }

    const result = await prisma.user_roles.deleteMany({
      where: { user_id, role_id },
    });

    if (result.count === 0) {
      throw new ApiError(404, "Role not assigned");
    }

    if (changed_by || session_id) {
      await auditLogService.createAuditLog({
      table_name: "user_roles",
      record_id: role_id,
      action: "DELETE",
      changed_by,
      session_id,
        old_data: existing,
        new_data: null,
      });
    }

    return result.count;
  }

  async getRolePermissions(roleId: number): Promise<string[]> {
    const role = await prisma.roles.findUnique({
      where: { id: roleId },
      include: { role_permissions: { include: { permissions: true } } },
    });
    if (!role) throw new ApiError(404, "Role not found");

    return (role as any).role_permissions?.map((rp: any) => rp.permissions.name) ?? [];
  }

  async getUserRoles(userId: number): Promise<string[]> {
    const user = await prisma.users.findUnique({ where: { id: userId } });
    if (!user) throw new ApiError(404, "User not found");

    const assignments = await prisma.user_roles.findMany({
      where: { user_id: userId },
      include: { roles: true },
    });
    return assignments.map((assignment: any) => assignment.roles.name);
  }

  async grantPermissionToRole(
    roleId: number,
    permissionId: number,
    changed_by?: number,
    session_id?: string
  ) {
    const role = await prisma.roles.findUnique({ where: { id: roleId } });
    if (!role) throw new ApiError(404, "Role not found");

    const permission = await prisma.permissions.findUnique({ where: { id: permissionId } });
    if (!permission) throw new ApiError(404, "Permission not found");

    const existing = await prisma.role_permissions.findUnique({
      where: { role_id_permission_id: { role_id: roleId, permission_id: permissionId } },
    });
    if (existing) throw new ApiError(409, "Permission already granted");

    const result = await prisma.role_permissions.create({
      data: { role_id: roleId, permission_id: permissionId },
    });

    if (changed_by || session_id) {
      await auditLogService.createAuditLog({
        table_name: "role_permissions",
        record_id: roleId,
        action: "CREATE",
        changed_by,
        session_id,
        old_data: null,
        new_data: result,
      });
    }

    return result;
  }

  async revokePermissionFromRole(
    roleId: number,
    permissionId: number,
    changed_by?: number,
    session_id?: string
  ): Promise<number> {
    const role = await prisma.roles.findUnique({ where: { id: roleId } });
    if (!role) throw new ApiError(404, "Role not found");

    const permission = await prisma.permissions.findUnique({ where: { id: permissionId } });
    if (!permission) throw new ApiError(404, "Permission not found");

    const result = await prisma.role_permissions.deleteMany({
      where: { role_id: roleId, permission_id: permissionId },
    });
    if (result.count === 0) throw new ApiError(404, "Permission not granted");

    if (changed_by || session_id) {
      await auditLogService.createAuditLog({
        table_name: "role_permissions",
        record_id: roleId,
        action: "DELETE",
        changed_by,
        session_id,
        old_data: { role_id: roleId, permission_id: permissionId },
        new_data: null,
      });
    }

    return result.count;
  }

  getDefaultRolePermissions(roleName: string): Permission[] {
    if (!Object.prototype.hasOwnProperty.call(ROLE_PERMISSIONS, roleName)) return [];
    return [...ROLE_PERMISSIONS[roleName as Role]];
  }

  async userHasRole(userId: number, roleId: number): Promise<boolean> {
    const assignment = await prisma.user_roles.findUnique({
      where: { user_id_role_id: { user_id: userId, role_id: roleId } },
    });
    return Boolean(assignment);
  }

  async roleExists(roleId: number): Promise<boolean> {
    const role = await prisma.roles.findUnique({ where: { id: roleId } });
    return Boolean(role);
  }
}

export const roleService = new RoleService();
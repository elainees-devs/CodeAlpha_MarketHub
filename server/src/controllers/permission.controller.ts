import { Request, Response, NextFunction } from "express";
import { permissionService } from "../services";
import { ApiError } from "../utils";

class PermissionController {
  // =====================================================
  // GET ALL PERMISSIONS (PAGINATED)
  // =====================================================
  async getAllPermissions(req: Request, res: Response, next: NextFunction) {
    try {
      const skip = req.query.skip !== undefined ? Number(req.query.skip) : undefined;
      const take = req.query.take !== undefined ? Number(req.query.take) : undefined;
      const page = skip !== undefined ? Math.floor(skip / (take ?? 50)) + 1 : (Number(req.query.page) || 1);
      const limit = take ?? (Number(req.query.limit) || 10);

      const result = await permissionService.getAllPermissions(page, limit);

      return res.status(200).json({
        success: true,
        message: "Permissions retrieved successfully",
        permissions: result.data,
        data: result.data,
        total: result.meta.total,
        skip: skip ?? (page - 1) * limit,
        take: limit,
        meta: result.meta,
      });
    } catch (error: any) {
      return next(new ApiError(500, error.message));
    }
  }

  async listAllPermissionNames(req: Request, res: Response, next: NextFunction) {
    try {
      const permissions = await permissionService.listAllPermissions();
      return res.status(200).json({ success: true, permissions, total: permissions.length });
    } catch (error: any) {
      return next(new ApiError(500, error.message));
    }
  }

  // =====================================================
  // GET PERMISSION BY ID
  // =====================================================
  async getPermissionById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);

      const permission = await permissionService.getPermissionById(id);

      return res.status(200).json({
        success: true,
        message: "Permission retrieved successfully",
        data: permission,
      });
    } catch (error: any) {
      return next(new ApiError(404, error.message));
    }
  }

  // =====================================================
  // CREATE PERMISSION
  // =====================================================
  async createPermission(req: Request, res: Response, next: NextFunction) {
    try {
      const { name, description } = req.body;

      if (!name) {
        return next(new ApiError(400, "name is required"));
      }

      const permission = await permissionService.createPermission(
        { name, description },
        (req as any).user?.id,
        (req as any).session_id
      );

      return res.status(201).json({
        success: true,
        message: "Permission created successfully",
        data: permission,
      });
    } catch (error: any) {
      return next(new ApiError(400, error.message));
    }
  }

  // =====================================================
  // UPDATE PERMISSION
  // =====================================================
  async updatePermission(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      const { name, description } = req.body;

      if (!name && !description) {
        return next(
          new ApiError(400, "At least one field (name or description) is required")
        );
      }

      const permission = await permissionService.updatePermission(
        id,
        { name, description },
        (req as any).user?.id,
        (req as any).session_id
      );

      return res.status(200).json({
        success: true,
        message: "Permission updated successfully",
        data: permission,
      });
    } catch (error: any) {
      return next(new ApiError(404, error.message));
    }
  }

  // =====================================================
  // DELETE PERMISSION
  // =====================================================
  async deletePermission(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);

      await permissionService.deletePermission(
        id,
        (req as any).user?.id,
        (req as any).session_id
      );

      return res.status(200).json({
        success: true,
        message: "Permission deleted successfully",
      });
    } catch (error: any) {
      return next(new ApiError(404, error.message));
    }
  }

  // =====================================================
  // GRANT / REVOKE (ROLE)
  // =====================================================
  async grantPermissionToRole(req: Request, res: Response, next: NextFunction) {
    try {
      const roleId = Number(req.params.roleId);
      const { permission, expiresAt, reason } = req.body;
      if (!permission) return next(new ApiError(400, "permission is required"));
      if (!permissionService.isValidPermission(permission)) return next(new ApiError(400, "Invalid permission"));
      if (expiresAt) {
        const parsed = new Date(expiresAt);
        if (Number.isNaN(parsed.getTime())) return next(new ApiError(400, "Invalid expiresAt timestamp"));
      }
      await permissionService.grantPermissionToRole(roleId, permission, (req as any).user?.id, (req as any).session_id, { expiresAt, reason });
      return res.status(200).json({ success: true, message: "Permission granted", role_id: roleId, permission, created_at: new Date().toISOString() });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 400, error.message));
    }
  }

  async revokePermissionFromRole(req: Request, res: Response, next: NextFunction) {
    try {
      const roleId = Number(req.params.roleId);
      const permission = String(req.params.permission);
      if (!permissionService.isValidPermission(permission)) return next(new ApiError(400, "Invalid permission"));
      await permissionService.revokePermissionFromRole(roleId, permission as any, (req as any).user?.id, (req as any).session_id);
      return res.status(200).json({ success: true, message: "Permission revoked" });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 400, error.message));
    }
  }

  async getRolePermissions(req: Request, res: Response, next: NextFunction) {
    try {
      const roleId = Number(req.params.roleId);
      const result = await permissionService.getRolePermissions(roleId);
      return res.status(200).json({ success: true, ...result });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 400, error.message));
    }
  }

  async replaceRolePermissions(req: Request, res: Response, next: NextFunction) {
    try {
      const roleId = Number(req.params.roleId);
      const { permissions } = req.body;
      if (!Array.isArray(permissions)) return next(new ApiError(400, "permissions must be an array"));
      for (const p of permissions) {
        if (!permissionService.isValidPermission(p)) return next(new ApiError(400, `Invalid permission: ${p}`));
      }
      const result = await permissionService.replaceRolePermissions(roleId, permissions, (req as any).user?.id, (req as any).session_id);
      return res.status(200).json({ success: true, ...result });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 400, error.message));
    }
  }

  // =====================================================
  // GRANT / REVOKE (USER)
  // =====================================================
  async grantPermissionToUser(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = Number(req.params.userId);
      const { permission, reason, expiresAt } = req.body;
      if (!permission) return next(new ApiError(400, "permission is required"));
      if (!permissionService.isValidPermission(permission)) return next(new ApiError(400, "Invalid permission"));
      if (expiresAt) {
        const parsed = new Date(expiresAt);
        if (Number.isNaN(parsed.getTime())) return next(new ApiError(400, "Invalid expiresAt timestamp"));
        if (parsed <= new Date()) return next(new ApiError(400, "expiresAt must be in the future"));
      }
      await permissionService.grantPermissionToUser(userId, permission, (req as any).user?.id, (req as any).session_id, { reason, expiresAt });
      return res.status(200).json({ success: true, message: "Permission granted to user", user_id: userId, permission, expires_at: expiresAt ?? null, created_at: new Date().toISOString() });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 400, error.message));
    }
  }

  async revokePermissionFromUser(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = Number(req.params.userId);
      const permission = String(req.params.permission);
      if (!permissionService.isValidPermission(permission)) return next(new ApiError(400, "Invalid permission"));
      await permissionService.revokePermissionFromUser(userId, permission as any, (req as any).user?.id, (req as any).session_id);
      return res.status(200).json({ success: true, message: "Permission revoked from user" });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 400, error.message));
    }
  }

  async listPermissionPresets(_req: Request, res: Response, next: NextFunction) {
    try {
      const presets = permissionService.listPresets();
      return res.status(200).json({ success: true, presets });
    } catch (error: any) {
      return next(new ApiError(500, error.message));
    }
  }

  async applyRolePreset(req: Request, res: Response, next: NextFunction) {
    try {
      const roleId = Number(req.params.roleId);
      const { preset } = req.body;
      if (!preset) return next(new ApiError(400, "preset is required"));
      const result = await permissionService.applyRolePreset(roleId, preset, (req as any).user?.id, (req as any).session_id);
      return res.status(200).json(result);
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 400, error.message));
    }
  }

  async applyUserPreset(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = Number(req.params.userId);
      const { preset, expiresAt } = req.body;
      if (!preset) return next(new ApiError(400, "preset is required"));
      const result = await permissionService.applyUserPreset(userId, preset, expiresAt, (req as any).user?.id, (req as any).session_id);
      return res.status(200).json(result);
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 400, error.message));
    }
  }

  async cleanupExpiredPermissions(_req: Request, res: Response, next: NextFunction) {
    try {
      const result = await permissionService.cleanupExpiredPermissions();
      return res.status(200).json({ success: true, ...result });
    } catch (error: any) {
      return next(new ApiError(500, error.message));
    }
  }

  async getUserEffectivePermissions(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = Number(req.params.userId);
      const actor = (req as any).user;
      if (!actor) return next(new ApiError(401, "Unauthorized: No user found"));
      const isAdmin = (actor.roles || []).some((r: any) => r.name === "ADMIN");
      if (!isAdmin && actor.id !== userId) return next(new ApiError(403, "Forbidden: Access denied"));
      const result = await permissionService.getUserEffectivePermissions(userId);
      return res.status(200).json({ success: true, ...result });
    } catch (error: any) {
      return next(new ApiError(error.statusCode || 400, error.message));
    }
  }
}

export const permissionController = new PermissionController();

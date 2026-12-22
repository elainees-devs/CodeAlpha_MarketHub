import { Router } from "express";
import { permissionController } from "../controllers";
import {
  authenticateMiddleware,
  requirePermission,
  validate,
} from "../middlewares";

import {
  CreatePermissionSchema,
  UpdatePermissionSchema,
  DeletePermissionSchema,
} from "../schemas";

const router = Router();

router.get(
  "/presets",
  authenticateMiddleware,
  requirePermission(["MANAGE_PERMISSIONS"]),
  (req, res, next) => permissionController.listPermissionPresets(req, res, next)
);

router.post(
  "/users/:userId/apply-preset",
  authenticateMiddleware,
  requirePermission(["GRANT_PERMISSION", "MANAGE_PERMISSIONS"]),
  (req, res, next) => permissionController.applyUserPreset(req, res, next)
);

router.post(
  "/cleanup-expired",
  authenticateMiddleware,
  requirePermission(["MANAGE_PERMISSIONS"]),
  (req, res, next) => permissionController.cleanupExpiredPermissions(req, res, next)
);

// =====================================================
// PERMISSION MANAGEMENT (ADMIN)
// =====================================================

// List all permission names (simple list)
router.get(
  "/all/names",
  authenticateMiddleware,
  requirePermission(["MANAGE_PERMISSIONS"]),
  (req, res, next) => permissionController.listAllPermissionNames(req, res, next)
);

// Grant permission to role
router.post(
  "/roles/:roleId/grant",
  authenticateMiddleware,
  requirePermission(["MANAGE_PERMISSIONS", "MANAGE_ROLES"]),
  (req, res, next) => permissionController.grantPermissionToRole(req, res, next)
);

// Revoke permission from role
router.delete(
  "/roles/:roleId/revoke/:permission",
  authenticateMiddleware,
  requirePermission(["MANAGE_PERMISSIONS", "MANAGE_ROLES"]),
  (req, res, next) => permissionController.revokePermissionFromRole(req, res, next)
);

// Get role permissions
router.get(
  "/roles/:roleId/permissions",
  authenticateMiddleware,
  requirePermission(["MANAGE_ROLES"]),
  (req, res, next) => permissionController.getRolePermissions(req, res, next)
);

// Replace role permissions
router.put(
  "/roles/:roleId/permissions",
  authenticateMiddleware,
  requirePermission(["MANAGE_PERMISSIONS", "MANAGE_ROLES"]),
  (req, res, next) => permissionController.replaceRolePermissions(req, res, next)
);

// Grant permission directly to user
router.post(
  "/users/:userId/grant",
  authenticateMiddleware,
  requirePermission(["GRANT_PERMISSION", "MANAGE_PERMISSIONS"]),
  (req, res, next) => permissionController.grantPermissionToUser(req, res, next)
);

// Revoke permission from user
router.delete(
  "/users/:userId/revoke/:permission",
  authenticateMiddleware,
  requirePermission(["REVOKE_PERMISSION", "MANAGE_PERMISSIONS"]),
  (req, res, next) => permissionController.revokePermissionFromUser(req, res, next)
);

// Get user's effective permissions (self or admin)
router.get(
  "/users/:userId/effective",
  authenticateMiddleware,
  (req, res, next) => permissionController.getUserEffectivePermissions(req, res, next)
);

// =====================================================
// GET ALL PERMISSIONS (PAGINATED)
// =====================================================
router.get(
  "/",
  authenticateMiddleware,
  requirePermission(["MANAGE_PERMISSIONS"]),
  (req, res, next) => permissionController.getAllPermissions(req, res, next)
);

// =====================================================
// GET PERMISSION BY ID
// =====================================================
router.get(
  "/:id",
  authenticateMiddleware,
  requirePermission(["MANAGE_PERMISSIONS"]),
  (req, res, next) => permissionController.getPermissionById(req, res, next)
);

// =====================================================
// CREATE PERMISSION (ADMIN ONLY)
// =====================================================
router.post(
  "/",
  authenticateMiddleware,
  requirePermission(["MANAGE_PERMISSIONS"]),
  validate(CreatePermissionSchema),
  (req, res, next) => permissionController.createPermission(req, res, next)
);

// =====================================================
// UPDATE PERMISSION (ADMIN ONLY)
// =====================================================
router.patch(
  "/:id",
  authenticateMiddleware,
  requirePermission(["MANAGE_PERMISSIONS"]),
  validate(UpdatePermissionSchema),
  (req, res, next) => permissionController.updatePermission(req, res, next)
);

// =====================================================
// DELETE PERMISSION (SUPERADMIN ONLY)
// =====================================================
router.delete(
  "/:id",
  authenticateMiddleware,
  requirePermission(["MANAGE_PERMISSIONS"]),
  validate(DeletePermissionSchema),
  (req, res, next) => permissionController.deletePermission(req, res, next)
);

export default router;

import { Router } from "express";
import { roleController } from "../controllers";
import { authenticateMiddleware, validate, requirePermission } from "../middlewares";
import {
  CreateRoleSchema,
  UpdateRoleSchema,
  DeleteRoleSchema,
} from "../schemas";

const router = Router();

// =====================================================
// GET ALL ROLES
// =====================================================
router.get("/", authenticateMiddleware, requirePermission(["MANAGE_ROLES"]), (req, res, next) =>
  roleController.getAllRoles(req, res, next)
);

// =====================================================
// GET ROLE BY ID
// =====================================================
router.get("/:id", authenticateMiddleware, requirePermission(["MANAGE_ROLES"]), (req, res, next) =>
  roleController.getRoleById(req, res, next)
);

// =====================================================
// CREATE ROLE
// =====================================================
router.post(
  "/",
  authenticateMiddleware,
  requirePermission(["MANAGE_ROLES"]),
  validate(CreateRoleSchema),
  (req, res, next) => roleController.createRole(req, res, next)
);

// =====================================================
// UPDATE ROLE
// =====================================================
router.put(
  "/:id",
  authenticateMiddleware,
  requirePermission(["MANAGE_ROLES"]),
  validate(UpdateRoleSchema),
  (req, res, next) => roleController.updateRole(req, res, next)
);

// =====================================================
// DELETE ROLE
// =====================================================
router.delete(
  "/:id",
  authenticateMiddleware,
  requirePermission(["MANAGE_ROLES"]),
  validate(DeleteRoleSchema),
  (req, res, next) => roleController.deleteRole(req, res, next)
);

// =====================================================
// ASSIGN ROLE TO USER
// =====================================================
router.post("/assign", authenticateMiddleware, requirePermission(["UPDATE_USER_ROLE"]), (req, res, next) =>
  roleController.assignRoleToUser(req, res, next)
);

// =====================================================
// REMOVE ROLE FROM USER
// =====================================================
router.post("/remove", authenticateMiddleware, requirePermission(["UPDATE_USER_ROLE"]), (req, res, next) =>
  roleController.removeRoleFromUser(req, res, next)
);

export default router;
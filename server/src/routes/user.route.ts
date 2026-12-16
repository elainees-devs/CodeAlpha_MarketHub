import { Router } from "express";
import { userController } from "../controllers";
import {
  authenticateMiddleware,
  validate,
  requireRole,
  requirePermission,
} from "../middlewares";
import { ApiError } from "../utils";
import { AuthRequest } from "../middlewares/auth.middleware";

import { UpdateUserSchema } from "../schemas/user.schema";

const router = Router();

const requireSelfOrAdmin = (req: AuthRequest, _res: any, next: any) => {
  const user = req.user;
  if (!user) return next(new ApiError(401, "Unauthorized: No user found"));
  const roles = (user.roles || []).map((r: any) => r.name);
  if (roles.includes("ADMIN")) return next();
  const id = Number(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  if (id !== user.id) return next(new ApiError(403, "Forbidden: Access denied"));
  return next();
};

// =====================================================
// GET ALL USERS (ADMIN ONLY)
// =====================================================
router.get(
  "/",
  authenticateMiddleware,
  requirePermission(["VIEW_USERS"]),
  (req, res, next) => userController.getAllUsers(req, res, next)
);

// =====================================================
// GET USER BY ID (self or admin)
// =====================================================
router.get(
  "/:id",
  authenticateMiddleware,
  requirePermission(["READ_USER"]),
  requireSelfOrAdmin,
  (req, res, next) => userController.getUserById(req, res, next)
);

// =====================================================
// GET USER BY EMAIL (ADMIN)
// =====================================================
router.get(
  "/email/:email",
  authenticateMiddleware,
  requirePermission(["VIEW_USERS"]),
  (req, res, next) => userController.getUserByEmail(req, res, next)
);

// =====================================================
// UPDATE USER (self or admin)
// =====================================================
router.patch(
  "/:id",
  authenticateMiddleware,
  requirePermission(["UPDATE_USER"]),
  requireSelfOrAdmin,
  validate(UpdateUserSchema),
  (req, res, next) => userController.updateUser(req, res, next)
);

// =====================================================
// DELETE USER (ADMIN ONLY)
// =====================================================
router.delete(
  "/:id",
  authenticateMiddleware,
  requirePermission(["DELETE_USER"]),
  (req, res, next) => userController.deleteUser(req, res, next)
);

export default router;

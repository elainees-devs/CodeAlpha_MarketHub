import { Router } from "express";
import { auditLogController } from "../controllers";
import { authenticateMiddleware, requirePermission } from "../middlewares";

const router = Router();

// =====================================================
// GET ALL AUDIT LOGS (ADMIN ONLY)
// =====================================================
router.get(
  "/",
  authenticateMiddleware,
  requirePermission(["VIEW_SYSTEM_LOGS"]),
  (req, res, next) => auditLogController.getAllAuditLogs(req, res, next)
);

// =====================================================
// GET AUDIT LOG BY ID (ADMIN ONLY)
// =====================================================
router.get(
  "/:id",
  authenticateMiddleware,
  requirePermission(["VIEW_SYSTEM_LOGS"]),
  (req, res, next) => auditLogController.getAuditLogById(req, res, next)
);

export default router;
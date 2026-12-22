import { auditLogService } from "../services/auditLog.service";
import { prisma } from "./index";
import logger from "./winstolLogger";

export type PermissionAuditAction =
  | "GRANT"
  | "REVOKE"
  | "DENY_PERMISSION"
  | "DENY_OWNERSHIP";

export interface PermissionAuditLog {
  id?: string;
  timestamp: Date;
  userId?: number; // Who made the action
  action: PermissionAuditAction;
  resourceType: string; // "PERMISSION", "ROLE", "USER"
  resourceId?: string | number;
  targetUserId?: number;
  targetRoleId?: number;
  permission?: string;
  reason?: string;
  ipAddress?: string;
  userAgent?: string;
  status: "SUCCESS" | "FAILURE";
  details?: Record<string, any>;
}

export async function logPermissionAudit(entry: PermissionAuditLog): Promise<void> {
  const payload = {
    ...entry,
    timestamp: entry.timestamp.toISOString(),
  };
  // structured log
  logger.info("permission_audit", payload as any);
  // persist in the dedicated permission audit table (best-effort)
  try {
    await prisma.permission_audit_logs.create({
      data: {
        actor_user_id: entry.userId ?? null,
        target_user_id: entry.targetUserId ?? null,
        target_role_id: entry.targetRoleId ?? null,
        action: entry.action,
        resource_type: entry.resourceType,
        resource_id: entry.resourceId === undefined ? null : String(entry.resourceId),
        permission: entry.permission ?? null,
        reason: entry.reason ?? null,
        ip_address: entry.ipAddress ?? null,
        user_agent: entry.userAgent ?? null,
        status: entry.status,
        ...(entry.details ? { details: entry.details } : {}),
        timestamp: entry.timestamp,
      },
    });
  } catch (e) {
    logger.warn("permission_audit_persist_failed", { error: (e as Error).message });
  }

  // compatibility fallback through the existing audit log table
  try {
    await auditLogService.createAuditLog({
      table_name: "permission_audit",
      record_id: Number(entry.resourceId ?? entry.targetUserId ?? entry.targetRoleId ?? 0),
      action: entry.action,
      changed_by: entry.userId,
      session_id: undefined,
      old_data: entry.status === "SUCCESS" ? null : (payload as any),
      new_data: (payload as any),
    });
  } catch (e) {
    // do not block request on audit persistence failures
    logger.warn("permission_audit_persist_failed", { error: (e as Error).message });
  }
}

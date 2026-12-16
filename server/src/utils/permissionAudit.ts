import { auditLogService } from "../services/auditLog.service";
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
  // persist via existing audit_logs table (best-effort)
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

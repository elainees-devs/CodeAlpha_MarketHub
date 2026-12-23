ALTER TABLE "role_permissions"
  ADD COLUMN "reason" TEXT,
  ADD COLUMN "granted_by" INTEGER;

CREATE TABLE "permission_audit_logs" (
  "id" TEXT NOT NULL,
  "actor_user_id" INTEGER,
  "target_user_id" INTEGER,
  "target_role_id" INTEGER,
  "action" TEXT NOT NULL,
  "resource_type" TEXT NOT NULL,
  "resource_id" TEXT,
  "permission" TEXT,
  "reason" TEXT,
  "ip_address" TEXT,
  "user_agent" TEXT,
  "status" TEXT NOT NULL,
  "details" JSONB,
  "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "permission_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "permission_audit_logs_actor_user_id_timestamp_idx"
  ON "permission_audit_logs"("actor_user_id", "timestamp");
CREATE INDEX "permission_audit_logs_resource_type_resource_id_idx"
  ON "permission_audit_logs"("resource_type", "resource_id");
CREATE INDEX "permission_audit_logs_action_idx" ON "permission_audit_logs"("action");
CREATE INDEX "permission_audit_logs_timestamp_idx" ON "permission_audit_logs"("timestamp");

ALTER TABLE "permission_audit_logs"
  ADD CONSTRAINT "permission_audit_logs_actor_user_id_fkey"
  FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "permission_audit_logs_target_user_id_fkey"
  FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "permission_audit_logs_target_role_id_fkey"
  FOREIGN KEY ("target_role_id") REFERENCES "roles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

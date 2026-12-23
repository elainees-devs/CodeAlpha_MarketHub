ALTER TABLE "user_permissions"
  ADD COLUMN "expires_at" TIMESTAMP(3),
  ADD COLUMN "reason" TEXT,
  ADD COLUMN "granted_by" INTEGER,
  ADD COLUMN "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "role_permissions"
  ADD COLUMN "expires_at" TIMESTAMP(3),
  ADD COLUMN "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "user_permissions_expires_at_idx" ON "user_permissions"("expires_at");
CREATE INDEX "role_permissions_expires_at_idx" ON "role_permissions"("expires_at");

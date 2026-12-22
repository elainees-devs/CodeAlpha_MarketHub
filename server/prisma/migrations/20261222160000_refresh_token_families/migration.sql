ALTER TABLE "refresh_tokens"
  ADD COLUMN "family_id" TEXT,
  ADD COLUMN "revoked_at" TIMESTAMP(3),
  ADD COLUMN "replaced_by_hash" TEXT,
  ADD COLUMN "reused_at" TIMESTAMP(3);

CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");
CREATE INDEX "refresh_tokens_user_id_revoked_at_idx" ON "refresh_tokens"("user_id", "revoked_at");

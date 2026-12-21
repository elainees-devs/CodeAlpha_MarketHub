-- Remove the Task 5 partial unique index: service locking is sufficient, and
-- a database index must not force ambiguous payments into FAILED.
DROP INDEX IF EXISTS "payments_one_unresolved_mpesa_attempt_key";

ALTER TABLE "payments"
  ADD COLUMN IF NOT EXISTS "reconciliation_attempt_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "last_reconciliation_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "next_reconciliation_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reconciliation_reason" TEXT;

CREATE TABLE IF NOT EXISTS "mpesa_reconciliation_attempts" (
  "id" SERIAL NOT NULL,
  "payment_id" INTEGER NOT NULL,
  "checkout_request_id" TEXT NOT NULL,
  "provider_result_code" INTEGER,
  "provider_result_desc" TEXT,
  "outcome" TEXT NOT NULL,
  "attempt_number" INTEGER NOT NULL,
  "next_attempt_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "mpesa_reconciliation_attempts_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "mpesa_reconciliation_attempts"
  ADD CONSTRAINT "mpesa_reconciliation_attempts_payment_id_fkey"
  FOREIGN KEY ("payment_id") REFERENCES "payments"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "mpesa_reconciliation_attempts_payment_id_idx"
  ON "mpesa_reconciliation_attempts"("payment_id");
CREATE INDEX IF NOT EXISTS "mpesa_reconciliation_attempts_checkout_request_id_idx"
  ON "mpesa_reconciliation_attempts"("checkout_request_id");
CREATE INDEX IF NOT EXISTS "payments_next_reconciliation_at_idx"
  ON "payments"("next_reconciliation_at");

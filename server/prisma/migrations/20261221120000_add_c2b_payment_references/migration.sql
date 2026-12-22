ALTER TYPE "payment_provider" ADD VALUE IF NOT EXISTS 'MPESA_C2B';

ALTER TABLE "payments"
ADD COLUMN IF NOT EXISTS "c2b_payment_reference" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "payments_c2b_payment_reference_key"
ON "payments"("c2b_payment_reference")
WHERE "c2b_payment_reference" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "payments_c2b_payment_reference_idx"
ON "payments"("c2b_payment_reference");

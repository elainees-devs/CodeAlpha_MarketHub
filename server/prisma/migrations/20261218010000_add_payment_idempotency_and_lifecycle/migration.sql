ALTER TYPE "payment_status" ADD VALUE IF NOT EXISTS 'UNKNOWN';
ALTER TYPE "payment_status" ADD VALUE IF NOT EXISTS 'SUCCESS';

ALTER TABLE "payments"
ADD COLUMN "customer_id" INTEGER,
ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'KES',
ADD COLUMN "idempotency_key" TEXT,
ADD COLUMN "merchant_request_id" TEXT,
ADD COLUMN "checkout_request_id" TEXT,
ADD COLUMN "provider_reference" TEXT,
ADD COLUMN "failure_reason" TEXT,
ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "paid_at" TIMESTAMP(3);

UPDATE "payments" AS payment
SET "customer_id" = "orders"."user_id"
FROM "orders"
WHERE payment."order_id" = "orders"."id"
  AND "orders"."user_id" IS NOT NULL;

ALTER TABLE "payments"
ADD CONSTRAINT "payments_customer_id_fkey"
FOREIGN KEY ("customer_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "payments_customer_id_idempotency_key_key"
ON "payments"("customer_id", "idempotency_key");

CREATE INDEX "payments_customer_id_idx" ON "payments"("customer_id");
CREATE INDEX "payments_checkout_request_id_idx" ON "payments"("checkout_request_id");
CREATE INDEX "payments_provider_reference_idx" ON "payments"("provider_reference");

ALTER TABLE "orders"
ADD COLUMN "checkout_idempotency_key" TEXT;

CREATE UNIQUE INDEX "orders_user_id_checkout_idempotency_key_key"
ON "orders"("user_id", "checkout_idempotency_key");

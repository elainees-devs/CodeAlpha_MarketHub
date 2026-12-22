-- Add unique checkout request protection and callback replay auditing.
CREATE TABLE "mpesa_callback_events" (
    "id" SERIAL NOT NULL,
    "payment_id" INTEGER,
    "checkout_request_id" TEXT NOT NULL,
    "merchant_request_id" TEXT,
    "provider_reference" TEXT,
    "payload_hash" TEXT NOT NULL,
    "result_code" INTEGER NOT NULL,
    "result_desc" TEXT NOT NULL,
    "amount" DECIMAL(10,2),
    "phone_number" TEXT,
    "outcome" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mpesa_callback_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mpesa_callback_events_payload_hash_key" ON "mpesa_callback_events"("payload_hash");
CREATE INDEX "mpesa_callback_events_checkout_request_id_idx" ON "mpesa_callback_events"("checkout_request_id");
CREATE INDEX "mpesa_callback_events_merchant_request_id_idx" ON "mpesa_callback_events"("merchant_request_id");
CREATE INDEX "mpesa_callback_events_payment_id_idx" ON "mpesa_callback_events"("payment_id");

ALTER TABLE "mpesa_callback_events"
ADD CONSTRAINT "mpesa_callback_events_payment_id_fkey"
FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS "payments_checkout_request_id_key" ON "payments"("checkout_request_id") WHERE "checkout_request_id" IS NOT NULL;

CREATE TYPE "c2b_transaction_status" AS ENUM (
  'RECEIVED',
  'VALIDATED',
  'PROCESSED',
  'AMOUNT_MISMATCH',
  'UNKNOWN_REFERENCE',
  'DUPLICATE',
  'FAILED'
);

CREATE TYPE "c2b_transaction_type" AS ENUM (
  'VALIDATION',
  'CONFIRMATION'
);

CREATE TABLE "c2b_transactions" (
  "id" SERIAL NOT NULL,
  "payment_id" INTEGER,
  "order_id" INTEGER,
  "transaction_id" TEXT NOT NULL,
  "transaction_type" "c2b_transaction_type" NOT NULL,
  "transaction_time" TIMESTAMP(3),
  "transaction_amount" DECIMAL(10,2) NOT NULL,
  "business_shortcode" TEXT NOT NULL,
  "bill_reference" TEXT NOT NULL,
  "phone_number" TEXT,
  "provider_response" JSONB,
  "processing_status" "c2b_transaction_status" NOT NULL DEFAULT 'RECEIVED',
  "reconciliation_reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "c2b_transactions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "c2b_transactions_transaction_id_key" UNIQUE ("transaction_id")
);

CREATE INDEX "c2b_transactions_bill_reference_idx"
ON "c2b_transactions"("bill_reference");

CREATE INDEX "c2b_transactions_payment_id_idx"
ON "c2b_transactions"("payment_id");

CREATE INDEX "c2b_transactions_order_id_idx"
ON "c2b_transactions"("order_id");

CREATE INDEX "c2b_transactions_processing_status_idx"
ON "c2b_transactions"("processing_status");

ALTER TABLE "c2b_transactions"
ADD CONSTRAINT "c2b_transactions_payment_id_fkey"
FOREIGN KEY ("payment_id") REFERENCES "payments"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "c2b_transactions"
ADD CONSTRAINT "c2b_transactions_order_id_fkey"
FOREIGN KEY ("order_id") REFERENCES "orders"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "c2b_reconciliation_attempts" (
    "id" SERIAL PRIMARY KEY,
    "c2b_transaction_id" INTEGER NOT NULL,
    "order_id" INTEGER,
    "payment_id" INTEGER,
    "evidence" TEXT,
    "reason" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "attempted_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "c2b_reconciliation_attempts_c2b_transaction_id_fkey"
        FOREIGN KEY ("c2b_transaction_id") REFERENCES "c2b_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "c2b_reconciliation_attempts_order_id_fkey"
        FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "c2b_reconciliation_attempts_payment_id_fkey"
        FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "c2b_reconciliation_attempts_c2b_transaction_id_idx"
    ON "c2b_reconciliation_attempts"("c2b_transaction_id");
CREATE INDEX "c2b_reconciliation_attempts_order_id_idx"
    ON "c2b_reconciliation_attempts"("order_id");
CREATE INDEX "c2b_reconciliation_attempts_payment_id_idx"
    ON "c2b_reconciliation_attempts"("payment_id");

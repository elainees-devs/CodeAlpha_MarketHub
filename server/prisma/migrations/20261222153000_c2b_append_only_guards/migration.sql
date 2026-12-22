ALTER TABLE "c2b_transactions"
DROP CONSTRAINT IF EXISTS "c2b_transactions_transaction_id_key";

CREATE INDEX IF NOT EXISTS "c2b_transactions_transaction_id_idx"
ON "c2b_transactions"("transaction_id");

CREATE OR REPLACE FUNCTION prevent_c2b_transactions_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'c2b_transactions rows are immutable and append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS c2b_transactions_immutable_guard ON c2b_transactions;
CREATE TRIGGER c2b_transactions_immutable_guard
BEFORE UPDATE OR DELETE ON c2b_transactions
FOR EACH ROW
EXECUTE FUNCTION prevent_c2b_transactions_mutation();

CREATE OR REPLACE FUNCTION prevent_c2b_reconciliation_attempts_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'c2b_reconciliation_attempts rows are immutable and append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS c2b_reconciliation_attempts_immutable_guard ON c2b_reconciliation_attempts;
CREATE TRIGGER c2b_reconciliation_attempts_immutable_guard
BEFORE UPDATE OR DELETE ON c2b_reconciliation_attempts
FOR EACH ROW
EXECUTE FUNCTION prevent_c2b_reconciliation_attempts_mutation();

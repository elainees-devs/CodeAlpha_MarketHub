-- Preserve one unresolved M-Pesa attempt per order and customer.
-- Existing duplicate unresolved attempts are moved to FAILED as a reversible cleanup;
-- the most recently created attempt remains protected as the active attempt.
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY order_id, customer_id
      ORDER BY created_at DESC, id DESC
    ) AS attempt_rank
  FROM payments
  WHERE provider = 'MPESA'
    AND customer_id IS NOT NULL
    AND status IN ('PENDING', 'PROCESSING', 'UNKNOWN')
)
UPDATE payments AS p
SET
  status = 'FAILED',
  failure_reason = 'Superseded duplicate unresolved M-Pesa attempt'
FROM ranked
WHERE p.id = ranked.id
  AND ranked.attempt_rank > 1;

CREATE UNIQUE INDEX "payments_one_unresolved_mpesa_attempt_key"
ON payments (order_id, customer_id)
WHERE provider = 'MPESA'
  AND customer_id IS NOT NULL
  AND status IN ('PENDING', 'PROCESSING', 'UNKNOWN');

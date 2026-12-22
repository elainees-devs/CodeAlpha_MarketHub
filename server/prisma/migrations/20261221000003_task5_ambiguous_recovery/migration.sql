-- Recover rows changed by the previously applied duplicate-cleanup migration.
-- These rows are ambiguous by construction: no receipt or paid timestamp proves
-- that Safaricom did or did not process them.
UPDATE payments
SET
  status = 'UNKNOWN',
  failure_reason = NULL,
  reconciliation_reason = 'Recovered ambiguous attempt superseded by duplicate cleanup'
WHERE provider = 'MPESA'
  AND status = 'FAILED'
  AND failure_reason = 'Superseded duplicate unresolved M-Pesa attempt'
  AND provider_reference IS NULL
  AND paid_at IS NULL;

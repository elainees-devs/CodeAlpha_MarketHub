ALTER TYPE "payment_provider" ADD VALUE IF NOT EXISTS 'COD';

CREATE UNIQUE INDEX "payments_provider_reference_key"
ON "payments"("provider_reference")
WHERE "provider_reference" IS NOT NULL;

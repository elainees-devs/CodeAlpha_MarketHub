-- Add COD collection audit fields
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "cod_collected_by" INTEGER;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "cod_collected_at" TIMESTAMP(3);

-- Remove C2B-specific payment columns (safe if already absent in fresh envs)
ALTER TABLE "payments" DROP COLUMN IF EXISTS "c2b_payment_reference";

-- Drop C2B tables (no longer supported)
DROP TABLE IF EXISTS "c2b_reconciliation_attempts";
DROP TABLE IF EXISTS "c2b_transactions";
DROP TYPE IF EXISTS "c2b_transaction_status";
DROP TYPE IF EXISTS "c2b_transaction_type";

-- Payment provider enum: keep only MPESA and COD.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_provider') THEN
    CREATE TYPE "payment_provider_new" AS ENUM ('MPESA', 'COD');
    ALTER TABLE "payments"
      ALTER COLUMN "provider" TYPE "payment_provider_new"
      USING (
        CASE
          WHEN "provider"::text = 'MPESA' THEN 'MPESA'::"payment_provider_new"
          WHEN "provider"::text = 'COD' THEN 'COD'::"payment_provider_new"
          ELSE 'MPESA'::"payment_provider_new"
        END
      );
    ALTER TYPE "payment_provider" RENAME TO "payment_provider_old";
    ALTER TYPE "payment_provider_new" RENAME TO "payment_provider";
    DROP TYPE "payment_provider_old";
  END IF;
END $$;

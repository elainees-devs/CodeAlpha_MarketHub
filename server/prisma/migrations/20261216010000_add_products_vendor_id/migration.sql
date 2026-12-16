-- Add products.vendor_id to align DB schema with Prisma model and service usage.
ALTER TABLE "products"
ADD COLUMN IF NOT EXISTS "vendor_id" INTEGER;

CREATE INDEX IF NOT EXISTS "products_vendor_id_idx"
ON "products"("vendor_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_vendor_id_fkey'
  ) THEN
    ALTER TABLE "products"
    ADD CONSTRAINT "products_vendor_id_fkey"
    FOREIGN KEY ("vendor_id")
    REFERENCES "users"("id")
    ON DELETE SET NULL
    ON UPDATE CASCADE;
  END IF;
END $$;

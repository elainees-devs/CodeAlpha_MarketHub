# Products Not Loading - Audit Report

Date: 2026-12-16

## Executive Summary
The UI message "Failed to fetch products" is a downstream symptom. The frontend is successfully calling the backend, but the backend `/api/products` endpoint returns `500 Internal Server Error` due to a Prisma/database schema mismatch.

## Primary Root Cause (Confirmed)
Your Prisma model expects `products.vendor_id`, but that column does not exist in your current database schema.

### Runtime evidence
`curl http://localhost:5000/api/products` returns:
- Status: `500 Internal Server Error`
- Error body includes:
  - `Invalid prisma.products.findMany() invocation`
  - `The column products.vendor_id does not exist in the current database.`

### Code evidence
- Frontend uses API base URL from env:
  - `client/src/services/apiClient.ts:9` -> `const baseURL = import.meta.env.VITE_API_URL;`
- Frontend fetches products from `/products`:
  - `client/src/services/productService.ts:13` -> `apiClient.get<ApiProductsResponse>("/products")`
- Backend route path is correct for that call:
  - `server/src/app/app.ts:33` -> `app.use("/api", routes)`
  - `server/src/routes/index.ts:45` -> `routes.use("/products", productRouter)`
  - Combined endpoint = `/api/products`
- Frontend error string shown in UI is just fallback handling:
  - `client/src/hooks/useProducts.ts:18` -> `setError("Failed to fetch products")`
  - `client/src/features/products/productSlice.ts:117` -> same fallback message
- Prisma schema expects `vendor_id` on products:
  - `server/prisma/schema.prisma` model `products` includes `vendor_id Int?` and relation `vendor users?`
- But migrations do not add `vendor_id` to `products`:
  - Search across `server/prisma/migrations/**/migration.sql` shows no `ALTER TABLE "products" ADD COLUMN "vendor_id" ...`

## Secondary Risk Found
CORS is hardcoded to one origin only:
- `server/src/app/app.ts:13` -> `origin: "http://localhost:5173"`

If frontend runs on a different host/port, product requests can fail even after DB fix.

## Why the UI currently fails
1. `useProducts()` calls `productApi.getAll()`.
2. API request reaches backend endpoint `/api/products`.
3. Prisma query in product service throws because DB lacks `products.vendor_id`.
4. Frontend catch block sets generic message: "Failed to fetch products".

## Recommended Fix Plan

### 1) Fix DB schema drift (required)
Create and apply a migration that adds nullable `vendor_id` to `products` and FK to `users(id)`:

```sql
ALTER TABLE "products" ADD COLUMN "vendor_id" INTEGER;
CREATE INDEX "products_vendor_id_idx" ON "products"("vendor_id");
ALTER TABLE "products"
  ADD CONSTRAINT "products_vendor_id_fkey"
  FOREIGN KEY ("vendor_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
```

Preferred workflow:
- Generate migration from Prisma schema changes.
- Apply migrations to your local DB.
- Regenerate Prisma client.

### 2) Validate endpoint after migration
- Re-test `GET /api/products` and confirm `200` with `{ success: true, data: [...] }`.
- Reload frontend; product cards should render.

### 3) Make CORS configurable (recommended)
Replace hardcoded origin with env-driven list to avoid future local/preview failures.

## Quick Verification Checklist
- `client/.env` has `VITE_API_URL=http://localhost:5000/api` (already correct).
- Backend is running on port `5000` (confirmed).
- `GET /api/products` returns `200` after migration.
- Home/Products pages no longer show "Failed to fetch products".

## Conclusion
This is not a frontend routing bug. It is a backend database migration mismatch: Prisma code expects `products.vendor_id`, but your actual DB does not have that column yet.

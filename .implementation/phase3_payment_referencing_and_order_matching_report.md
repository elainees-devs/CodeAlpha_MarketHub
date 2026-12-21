# Phase 3 - Payment Reference and Order Matching

**Report date:** `2026-12-21`

## Status

**Phase 3 is implemented locally and awaiting database migration and live C2B verification.** The implementation now creates a stored C2B provider attempt, generates a stable BillRefNumber, exposes backend-derived Paybill instructions, and matches confirmation callbacks only against the stored reference.

## Payment Reference

A C2B payment uses:

- Provider: `MPESA_C2B`
- Stored field: `c2b_payment_reference`
- Format: `MH` + six-digit order ID + eight-character random alphanumeric suffix
- Example: `MH000041A1B2C3D4`

The reference:

- Is unique because the database column has a unique constraint.
- Is generated inside the payment transaction.
- Is stored before it is returned to the customer.
- Contains no customer phone number or name.
- Is intended to fit within Safaricom's BillRefNumber field limit.

The Prisma migration adds:

- `MPESA_C2B` to `payment_provider`.
- `payments.c2b_payment_reference`.
- A unique partial index for non-empty references.
- A lookup index for reference matching.

## Backend Instructions

The payment response can include:

- `c2b_paybill_number`: configured `MPESA_SHORTCODE`
- `c2b_payment_reference`: generated account reference
- `c2b_amount`: order total

The frontend displays these values after calling the backend. It does not hardcode the Paybill number or account reference.

## Checkout Behavior

The checkout now offers:

- M-Pesa STK Push
- M-Pesa Paybill
- Cash on Delivery

Selecting M-Pesa Paybill creates an `MPESA_C2B` payment attempt and displays:

- Paybill Number
- Account Number
- Amount

## Matching Rules

C2B validation and confirmation now require:

- Merchant shortcode to match `MPESA_SHORTCODE`.
- Exact `BillRefNumber` match against `c2b_payment_reference`.
- Provider to be `MPESA_C2B`.
- Payment status to be eligible.
- Exact amount match against payment and order totals.
- Exact or absent `TransID` duplicate handling.

Unknown references do not confirm an order and are quarantined as callback events.

Amount mismatches do not confirm an order and are quarantined for reconciliation.

Duplicate `TransID` callbacks are recorded and do not create a second successful payment.

One C2B transaction is matched to one stored payment reference and one order only.

## Atomic Processing

Confirmation processing:

1. Validates the C2B payload.
2. Locks the payment row.
3. Checks duplicate `TransID` and reference conflicts.
4. Verifies the stored reference, provider, status, currency, customer, and amount.
5. Updates the payment record first.
6. Confirms the order only within the same database transaction.

## Regression Results

C2B callback suite:

- Test suites: 1 passed
- Tests: 4 passed
- Tests failed: 0
- Tests skipped: 0

C2B registration suite:

- Test suites: 1 passed
- Tests: 4 passed
- Tests failed: 0
- Tests skipped: 0

Prisma:

- Prisma client generation passed.

TypeScript:

- Server typecheck passed.
- Client typecheck passed.

## Migration Status

Migration created:

- `server/prisma/migrations/20261221120000_add_c2b_payment_references/migration.sql`

The migration was not applied to the database during implementation.

## Live Verification Remaining

- Apply the migration to the target database.
- Confirm the official Safaricom BillRefNumber length and character rules.
- Verify the backend-generated reference appears and remains unchanged in checkout.
- Send a valid C2B validation callback.
- Send a successful C2B confirmation callback.
- Verify unknown-reference quarantine.
- Verify amount-mismatch quarantine.
- Verify duplicate `TransID` behavior.
- Confirm the provider's callback response contract.

## Final Assessment

Phase 3 provides the local database and application structure for reliable C2B reference matching and backend-generated payment instructions.

It is not production-ready until the migration is applied, official Safaricom field limits are confirmed, and live callback behavior is observed.

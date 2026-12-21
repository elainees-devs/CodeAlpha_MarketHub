# Phase 1 - C2B API Configuration and URL Registration

**Report date:** `2026-12-21`

## Status

**Phase 1 implementation is complete for the local codebase.** The application now includes a dedicated C2B URL registration service and a protected administrative endpoint.

No live Daraja registration request was made. Provider registration and callback reachability remain to be verified against the sandbox or production environment.

## Implementation Summary

### Dedicated C2B Registration Service

Added:

- `server/src/services/c2bRegistration.service.ts`
- `server/src/services/c2bRegistration.service.test.ts`
- `server/jest.c2b.config.cjs`

The service:

- Uses `MPESA_ENVIRONMENT` to select the sandbox or production Daraja base URL.
- Obtains an OAuth access token using `MPESA_CONSUMER_KEY` and `MPESA_CONSUMER_SECRET`.
- Validates `MPESA_SHORTCODE`, `MPESA_C2B_CONFIRMATION_URL`, `MPESA_C2B_VALIDATION_URL`, and `MPESA_C2B_RESPONSE_TYPE`.
- Requires all C2B URLs to use HTTPS.
- Sends `ShortCode`, `ResponseType`, `ConfirmationURL`, and `ValidationURL` to the Daraja C2B register URL endpoint.
- Treats provider `ResponseCode: "0"` as successful registration.
- Treats a non-zero or missing provider response code as a failed registration.
- Records success or failure through the existing audit logging service.
- Does not log consumer secrets, consumer keys, passkeys, or OAuth access tokens.

### Admin API Endpoint

Added:

- `POST /api/payments/c2b/register-url`

Protection:

- Requires authentication.
- Requires the `ADMIN` role.

The endpoint is intentionally separated from customer checkout and from the existing STK Push callback at:

- `POST /api/payments/callback/mpesa`

## Environment Variables

Required C2B variables:

```env
MPESA_C2B_CONFIRMATION_URL=https://your-domain/api/payments/c2b/confirmation
MPESA_C2B_VALIDATION_URL=https://your-domain/api/payments/c2b/validation
MPESA_C2B_RESPONSE_TYPE=Completed
```

Existing M-Pesa variables remain required:

```env
MPESA_ENVIRONMENT=sandbox
MPESA_CONSUMER_KEY=your_consumer_key
MPESA_CONSUMER_SECRET=your_consumer_secret
MPESA_SHORTCODE=your_shortcode
```

Supported `MPESA_C2B_RESPONSE_TYPE` values:

- `Completed`
- `Cancelled`

The C2B confirmation and validation URLs must not reuse the existing STK Push callback URL.

## Provider Endpoints

Sandbox:

`https://sandbox.safaricom.co.ke/mpesa/c2b/v2/registerurl`

Production:

`https://api.safaricom.co.ke/mpesa/c2b/v2/registerurl`

## Request Contract

The registration service sends:

```json
{
  "ShortCode": "configured_shortcode",
  "ResponseType": "Completed",
  "ConfirmationURL": "https://your-domain/api/payments/c2b/confirmation",
  "ValidationURL": "https://your-domain/api/payments/c2b/validation"
}
```

The code validates provider `ResponseCode`, `ResponseDescription`, `ConversationID`, and `OriginatorCoversationID`/`OriginatorConversationID` when supplied.

## Route and Documentation Changes

Updated:

- `server/src/controllers/payment.controller.ts`
- `server/src/routes/payment.route.ts`
- `server/src/services/index.ts`
- `server/README.md`

The README now documents:

- C2B environment variables.
- The admin-only registration endpoint.
- The separate STK Push callback route.

## Regression Results

Focused C2B suite:

- Command: `npx jest --config jest.c2b.config.cjs --runInBand src/services/c2bRegistration.service.test.ts`
- Test suites: 1 passed
- Tests: 4 passed
- Tests failed: 0
- Tests skipped: 0

Server TypeScript check:

- Command: `npx tsc --noEmit --pretty false`
- Result: passed

Covered local cases:

- Successful provider response and audit success.
- Non-zero provider response is reported as registration failure.
- Missing confirmation URL is rejected.
- Unsupported C2B response type is rejected.

## Security and Isolation

- The registration endpoint is restricted to administrators.
- C2B registration is not executed during customer checkout.
- Existing STK Push callback payload handling was not changed.
- Existing STK Push reconciliation, idempotency, and callback protections were not modified.
- Frontend payment success behavior was not modified.
- No credentials or access tokens are stored in source code or printed by the service.

## Live Verification Status

The following remain unverified until a controlled sandbox environment is available:

- OAuth credentials against the live sandbox.
- Successful registration of both C2B URLs.
- Provider response values and conversation IDs.
- Public HTTPS reachability of confirmation and validation URLs.
- Safaricom callback delivery to the C2B endpoints.

## Not Implemented in Phase 1

The following phases remain outside this report:

- C2B confirmation callback processing.
- C2B validation callback processing.
- Automatic order and account-reference matching.
- C2B duplicate transaction protection.
- C2B unknown-payment quarantine.
- C2B manual reconciliation workflows.
- Frontend C2B Paybill instructions or selection.

## Final Assessment

Phase 1 provides a secure, admin-protected mechanism to submit C2B URL registration and inspect the provider response code.

It does not by itself prove that Safaricom has registered the URLs. Live provider registration must be observed and recorded before C2B callbacks are enabled for customer payments.

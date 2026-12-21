# Phase 1 - Safaricom Daraja Sandbox Verification Report

**Report refresh:** `2026-12-21`

## Status

**Sandbox verification is blocked by callback reachability and server activation.** OAuth credentials were accepted by the Daraja sandbox, but no real STK Push was initiated because the callback endpoint is not currently reachable and the configured callback path is incorrect.

No provider success, callback, receipt, timeout, cancellation, or reconciliation result was fabricated.

## Environment Prerequisites

- Daraja environment: sandbox
- Shortcode: `174379`
- Consumer key: configured; redacted
- Consumer secret: configured; redacted
- Passkey: configured; redacted
- Local API port: `5000`
- Local server: not running during verification
- Public tunnel process: no `ngrok`, `cloudflared`, or local tunnel process detected
- Configured callback URL: `https://8b0f-41-90-172-244.ngrok-free.app/api/mpesa/callback`
- Actual application callback route: `POST /api/payments/callback/mpesa`
- Configured callback probe: HTTP `404`

## Daraja Authentication

A credentialed sandbox OAuth request was made to:

`GET https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials`

Redacted result:

```json
{
  "httpStatus": 200,
  "accessTokenPresent": true,
  "expiryPresent": true
}
```

This verifies that the configured sandbox consumer credentials can obtain an access token. It does not verify STK Push or callback behavior.

## Callback Reachability

The configured callback URL was probed without payment data. It returned HTTP `404`.

There are two separate blockers:

1. The server was not listening on `127.0.0.1:5000` during verification.
2. The configured callback path `/api/mpesa/callback` does not match the application route `/api/payments/callback/mpesa`.

A public callback URL must forward to:

`https://<public-host>/api/payments/callback/mpesa`

No callback payload was received during this verification attempt.

## Required Sandbox Test Results

| Test | Status | Evidence |
| --- | --- | --- |
| 1. Initiate real sandbox STK Push | Blocked | Callback server is not active and callback URL is incorrect |
| 2. Verify customer receives STK Push | Blocked | No STK Push initiated |
| 3. Complete successful sandbox payment | Blocked | No STK Push initiated |
| 4. Verify callback delivery and payload | Blocked | Callback URL returned 404 and server was stopped |
| 5. Verify receipt, amount, phone and checkout reference | Blocked | No real callback received |
| 6. Customer cancellation | Blocked | No real STK Push initiated |
| 7. Incorrect PIN or definitive failure | Blocked | No real STK Push initiated |
| 8. STK Push timeout | Blocked | No real STK Push initiated |
| 9. STK Query success, failure and inconclusive | Blocked | No real checkout reference exists |
| 10. Delayed and duplicate callbacks | Blocked | No live callback delivery |
| 11. Callback/reference mismatch | Blocked | No live callback delivery |
| 12. UNKNOWN cannot trigger another STK Push | Local test only | 19 focused tests passed; live Safaricom behavior not verified |
| 13. Verified evidence confirms order once | Local test only | 19 focused tests passed; live callback not verified |

## Actual Callback Payload

No actual Daraja callback payload was observed.

The implementation currently expects a Daraja STK Push callback envelope containing:

- `Body.stkCallback.CheckoutRequestID`
- `Body.stkCallback.MerchantRequestID` when supplied
- `Body.stkCallback.ResultCode`
- `Body.stkCallback.ResultDesc`
- `CallbackMetadata.Item` for successful callbacks

Expected successful metadata names used by the implementation:

- `Amount`
- `MpesaReceiptNumber`
- `PhoneNumber`

These are implementation expectations based on the local Daraja integration contract, not live sandbox observations.

## Actual STK Query Responses

No real checkout reference was available, so no STK Query response was obtained.

## Receipt, Duplicate Callback and Timeout Results

No real sandbox evidence was obtained for:

- Receipt number verification
- Amount verification
- Phone number verification
- Checkout and merchant reference matching
- Duplicate callback replay
- Callback/reference mismatch
- Customer cancellation
- Incorrect PIN
- STK Push timeout

## Reconciliation

The local implementation has the following reconciliation controls:

- Scheduled reconciliation interval in the server process
- Maximum of 6 reconciliation attempts
- Exponential backoff capped at 1 hour
- Provider timeout preserved as `UNKNOWN`
- `1037` and inconclusive responses remain `UNKNOWN`
- Result `0` remains `UNKNOWN` until receipt evidence is available
- No blind retry is permitted for unresolved attempts
- Reconciliation attempts are persisted

Live six-attempt behavior was not verified against Daraja.

## Regression Results

Refresh run on `2026-12-21`:

Focused payment suite:

- Command: `npx jest --config jest.task2.config.cjs --runInBand src/services/payment.service.task2.test.ts`
- Test suites: 1 passed
- Tests: 19 passed
- Tests failed: 0
- Tests skipped: 0

Callback/readiness suite:

- Command: `JWT_SECRET=<test-only-value> npx jest --config jest.readiness.config.cjs --runInBand src/routes/readiness.route.test.ts`
- Test suites: 1 passed
- Tests: 3 passed
- Tests failed: 0
- Tests skipped: 0

Server TypeScript check:

- Command: `npx tsc --noEmit --pretty false`
- Result: passed

The default `npm test` command does not use the repository's TypeScript Jest configurations and is not a valid substitute for the focused commands above.

## Issues Discovered

1. The callback server was stopped during the original verification attempt.
2. No public tunnel process was active during the original verification attempt.
3. The previously configured callback URL used a non-existing local callback path.
4. The public callback probe returned `404`.
5. Real STK Push testing could not proceed safely without a reachable callback endpoint.
6. The `.env` file contains the M-Pesa configuration keys, but credentials and callback reachability were not revalidated publicly in this report refresh.

## Required Remediation Before Sandbox Testing

1. Start the API server on port `5000`.
2. Start a public HTTPS tunnel.
3. Set `MPESA_CALLBACK_URL` to the tunnel URL plus `/api/payments/callback/mpesa`.
4. Verify the public callback URL returns a controlled application response instead of `404`; do not use a malformed payload unless expected validation behavior is being tested.
5. Confirm the server process loads the sandbox environment and callback configuration.
6. Use a Daraja sandbox test phone number and no real money.
7. Initiate STK Push only after callback reachability and the canonical route are confirmed.

## Security Notes

- Consumer credentials, secrets and passkeys were not printed.
- The report contains no access token or secret values.
- Callback configuration uses environment variables.
- Real customer phone numbers and real money must not be used.

## Final Assessment

Sandbox authentication is usable, but live Daraja STK Push and callback verification remain blocked. Local regression validation is passing, with 19 focused payment tests and 3 callback-readiness tests passing, plus a passing server TypeScript check.

No production readiness claim should be made until the callback route is reachable and the real successful, failed, cancelled, timeout, duplicate, mismatch and reconciliation scenarios are observed.

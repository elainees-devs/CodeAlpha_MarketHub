import { createHmac } from "crypto";
import { authenticateCallback } from "../../src/middlewares/callbackAuthentication.middleware";

const makeRequest = (options?: {
  ip?: string;
  sharedSecretHeader?: string;
  signatureHeader?: string;
  rawBody?: string;
}) => ({
  socket: { remoteAddress: options?.ip ?? "127.0.0.1" },
  body: options?.rawBody ? undefined : { Body: { stkCallback: { CheckoutRequestID: "checkout-1", ResultCode: 0 } } },
  rawBody: options?.rawBody,
  get: (name: string) => {
    if (name === "x-mpesa-callback-secret") return options?.sharedSecretHeader;
    if (name === "x-mpesa-signature") return options?.signatureHeader;
    return undefined;
  },
});

describe("authenticateCallback", () => {
  const originalEnvironment = process.env;

  beforeEach(() => {
    process.env = { ...originalEnvironment, NODE_ENV: "production" };
  });

  afterAll(() => {
    process.env = originalEnvironment;
  });

  it("fails closed in production without callback controls", () => {
    delete process.env.MPESA_CALLBACK_SECRET;
    delete process.env.MPESA_CALLBACK_TOKEN;
    delete process.env.MPESA_CALLBACK_ALLOWED_IPS;

    const next = jest.fn();
    authenticateCallback(makeRequest() as any, {} as any, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 503 }));
  });

  it("rejects an invalid HMAC signature when MPESA_CALLBACK_SECRET is configured", () => {
    process.env.MPESA_CALLBACK_SECRET = "correct-secret";

    const next = jest.fn();
    authenticateCallback(makeRequest({ signatureHeader: "bad-signature" }) as any, {} as any, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
  });

  it("accepts a valid HMAC signature and allowed IP", () => {
    process.env.MPESA_CALLBACK_SECRET = "signing-secret";
    process.env.MPESA_CALLBACK_ALLOWED_IPS = "127.0.0.1,10.0.0.0/8";

    const rawBody = JSON.stringify({ Body: { stkCallback: { CheckoutRequestID: "checkout-1", ResultCode: 0 } } });
    const signature = createHmac("sha256", "signing-secret").update(rawBody).digest("hex");

    const next = jest.fn();
    authenticateCallback(makeRequest({ signatureHeader: signature, rawBody }) as any, {} as any, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]).toEqual([]);
  });

  it("accepts signature header with sha256= prefix", () => {
    process.env.MPESA_CALLBACK_SECRET = "signing-secret";

    const rawBody = JSON.stringify({ Body: { stkCallback: { CheckoutRequestID: "checkout-2", ResultCode: 0 } } });
    const signature = createHmac("sha256", "signing-secret").update(rawBody).digest("hex");

    const next = jest.fn();
    authenticateCallback(makeRequest({ signatureHeader: `sha256=${signature}`, rawBody }) as any, {} as any, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]).toEqual([]);
  });

  it("accepts legacy shared secret header for backward compatibility", () => {
    process.env.MPESA_CALLBACK_SECRET = "correct-secret";

    const next = jest.fn();
    authenticateCallback(makeRequest({ sharedSecretHeader: "correct-secret" }) as any, {} as any, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]).toEqual([]);
  });

  it("falls back to MPESA_CALLBACK_TOKEN via x-mpesa-signature when secret is not configured", () => {
    delete process.env.MPESA_CALLBACK_SECRET;
    process.env.MPESA_CALLBACK_TOKEN = "legacy-token";

    const next = jest.fn();
    authenticateCallback(makeRequest({ signatureHeader: "legacy-token" }) as any, {} as any, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]).toEqual([]);
  });

  it("rejects token fallback when x-mpesa-signature does not match MPESA_CALLBACK_TOKEN", () => {
    delete process.env.MPESA_CALLBACK_SECRET;
    process.env.MPESA_CALLBACK_TOKEN = "legacy-token";

    const next = jest.fn();
    authenticateCallback(makeRequest({ signatureHeader: "wrong-token" }) as any, {} as any, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
  });

  it("rejects an IP outside the allowlist", () => {
    delete process.env.MPESA_CALLBACK_SECRET;
    delete process.env.MPESA_CALLBACK_TOKEN;
    process.env.MPESA_CALLBACK_ALLOWED_IPS = "10.0.0.0/8";

    const next = jest.fn();
    authenticateCallback(makeRequest() as any, {} as any, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
  });
});

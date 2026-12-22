import { authenticateCallback } from "../../src/middlewares/callbackAuthentication.middleware";

const makeRequest = (ip: string, secret?: string) => ({
  socket: { remoteAddress: ip },
  get: (name: string) => name === "x-mpesa-callback-secret" ? secret : undefined,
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
    delete process.env.MPESA_CALLBACK_ALLOWED_IPS;

    const next = jest.fn();
    authenticateCallback(makeRequest("127.0.0.1") as any, {} as any, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 503 }));
  });

  it("rejects an invalid shared callback secret", () => {
    process.env.MPESA_CALLBACK_SECRET = "correct-secret";

    const next = jest.fn();
    authenticateCallback(makeRequest("127.0.0.1", "wrong-secret") as any, {} as any, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
  });

  it("accepts a valid secret and allowed IP", () => {
    process.env.MPESA_CALLBACK_SECRET = "correct-secret";
    process.env.MPESA_CALLBACK_ALLOWED_IPS = "127.0.0.1,10.0.0.0/8";

    const next = jest.fn();
    authenticateCallback(makeRequest("127.0.0.1", "correct-secret") as any, {} as any, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]).toEqual([]);
  });

  it("rejects an IP outside the allowlist", () => {
    delete process.env.MPESA_CALLBACK_SECRET;
    process.env.MPESA_CALLBACK_ALLOWED_IPS = "10.0.0.0/8";

    const next = jest.fn();
    authenticateCallback(makeRequest("127.0.0.1") as any, {} as any, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
  });
});

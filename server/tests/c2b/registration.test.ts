jest.mock("axios");
jest.mock("../../src/services/auditLog.service", () => ({
  auditLogService: { createAuditLog: jest.fn() },
}));

import axios from "axios";
import { c2bRegistrationService } from "../../src/services/c2bRegistration.service";
import { auditLogService } from "../../src/services/auditLog.service";

const mockAxios = axios as jest.Mocked<typeof axios>;
const mockAuditLog = auditLogService as jest.Mocked<typeof auditLogService>;

describe("C2B URL registration", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      MPESA_ENVIRONMENT: "sandbox",
      MPESA_CONSUMER_KEY: "test-key",
      MPESA_CONSUMER_SECRET: "test-secret",
      MPESA_SHORTCODE: "174379",
      MPESA_C2B_CONFIRMATION_URL: "https://example.com/api/payments/c2b/confirmation",
      MPESA_C2B_VALIDATION_URL: "https://example.com/api/payments/c2b/validation",
      MPESA_C2B_RESPONSE_TYPE: "Completed",
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("registers C2B URLs and records the successful provider response", async () => {
    mockAxios.get.mockResolvedValue({ data: { access_token: "test-access-token" } } as any);
    mockAxios.post.mockResolvedValue({
      data: {
        OriginatorCoversationID: "originator-id",
        ConversationID: "conversation-id",
        ResponseCode: "0",
        ResponseDescription: "success",
      },
    } as any);

    await expect(c2bRegistrationService.registerUrls(42, "session-1")).resolves.toEqual({
      status: "REGISTERED",
      responseCode: "0",
      responseDescription: "success",
      originatorConversationId: "originator-id",
      conversationId: "conversation-id",
    });
    expect(mockAuditLog.createAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      action: "C2B_REGISTER_URL_SUCCESS",
      changed_by: 42,
    }));
  });

  it("rejects a provider response code that is not successful", async () => {
    mockAxios.get.mockResolvedValue({ data: { access_token: "test-access-token" } } as any);
    mockAxios.post.mockResolvedValue({
      data: { ResponseCode: "500.001.1001", ResponseDescription: "Invalid initiator information" },
    } as any);

    await expect(c2bRegistrationService.registerUrls()).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringContaining("Safaricom C2B URL registration failed"),
    });
  });

  it("requires C2B confirmation and validation URLs", async () => {
    delete process.env.MPESA_C2B_CONFIRMATION_URL;

    await expect(c2bRegistrationService.registerUrls()).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringContaining("MPESA_C2B_CONFIRMATION_URL"),
    });
  });

  it("rejects unsupported C2B response types", async () => {
    process.env.MPESA_C2B_RESPONSE_TYPE = "Invalid";

    await expect(c2bRegistrationService.registerUrls()).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringContaining("Completed"),
    });
  });
});

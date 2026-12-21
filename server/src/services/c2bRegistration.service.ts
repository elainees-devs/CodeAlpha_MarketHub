import axios from "axios";
import { ApiError } from "../utils/app-error";
import { auditLogService } from "./auditLog.service";

export type C2bRegistrationResult = {
  status: "REGISTERED" | "FAILED";
  responseCode: string;
  responseDescription: string;
  originatorConversationId?: string;
  conversationId?: string;
};

class C2bRegistrationService {
  private getEnvironment(): "sandbox" | "production" {
    return process.env.MPESA_ENVIRONMENT === "production" ? "production" : "sandbox";
  }

  private getBaseUrl(): string {
    return this.getEnvironment() === "production"
      ? "https://api.safaricom.co.ke"
      : "https://sandbox.safaricom.co.ke";
  }

  private validateHttpsUrl(name: string, value: string | undefined): string {
    if (!value) throw new ApiError(503, `M-Pesa C2B is not configured. Missing: ${name}`);

    try {
      const parsed = new URL(value);
      if (parsed.protocol !== "https:") {
        throw new ApiError(503, `${name} must use HTTPS`);
      }
      return value;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(503, `${name} is invalid`);
    }
  }

  private async getAccessToken(): Promise<string> {
    const consumerKey = process.env.MPESA_CONSUMER_KEY;
    const consumerSecret = process.env.MPESA_CONSUMER_SECRET;
    if (!consumerKey || !consumerSecret) {
      throw new ApiError(503, "M-Pesa C2B is not configured. Missing: MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET");
    }

    try {
      const response = await axios.get(
        `${this.getBaseUrl()}/oauth/v1/generate?grant_type=client_credentials`,
        {
          auth: { username: consumerKey, password: consumerSecret },
          timeout: 15000,
        },
      );
      const accessToken = response.data?.access_token;
      if (typeof accessToken !== "string" || !accessToken) {
        throw new ApiError(502, "Safaricom did not return an access token");
      }
      return accessToken;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(502, "Unable to authenticate with Safaricom M-Pesa");
    }
  }

  async registerUrls(changedBy?: number, sessionId?: string): Promise<C2bRegistrationResult> {
    const shortCode = process.env.MPESA_SHORTCODE;
    const responseType = process.env.MPESA_C2B_RESPONSE_TYPE;
    const confirmationUrl = this.validateHttpsUrl("MPESA_C2B_CONFIRMATION_URL", process.env.MPESA_C2B_CONFIRMATION_URL);
    const validationUrl = this.validateHttpsUrl("MPESA_C2B_VALIDATION_URL", process.env.MPESA_C2B_VALIDATION_URL);

    const missing: string[] = [];
    if (!shortCode) missing.push("MPESA_SHORTCODE");
    if (!responseType) missing.push("MPESA_C2B_RESPONSE_TYPE");
    if (missing.length > 0) {
      throw new ApiError(503, `M-Pesa C2B is not configured. Missing: ${missing.join(", ")}`);
    }
    if (!shortCode || !responseType) {
      throw new ApiError(503, "M-Pesa C2B shortcode and response type are required");
    }
    if (!/^\d+$/.test(shortCode)) {
      throw new ApiError(503, "MPESA_SHORTCODE must contain digits only");
    }
    if (responseType !== "Completed" && responseType !== "Cancelled") {
      throw new ApiError(503, 'MPESA_C2B_RESPONSE_TYPE must be either "Completed" or "Cancelled"');
    }

    const accessToken = await this.getAccessToken();

    try {
      const response = await axios.post(
        `${this.getBaseUrl()}/mpesa/c2b/v2/registerurl`,
        {
          ShortCode: shortCode,
          ResponseType: responseType,
          ConfirmationURL: confirmationUrl,
          ValidationURL: validationUrl,
        },
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: 15000,
        },
      );

      const data = response.data ?? {};
      const responseCode = String(data.ResponseCode ?? "");
      const responseDescription = String(data.ResponseDescription ?? "No response description returned");
      const originatorConversationId = typeof data.OriginatorCoversationID === "string"
        ? data.OriginatorCoversationID
        : typeof data.OriginatorConversationID === "string"
          ? data.OriginatorConversationID
          : undefined;
      const conversationId = typeof data.ConversationID === "string"
        ? data.ConversationID
        : undefined;

      const result: C2bRegistrationResult = {
        status: responseCode === "0" ? "REGISTERED" : "FAILED",
        responseCode,
        responseDescription,
        originatorConversationId,
        conversationId,
      };

      await auditLogService.createAuditLog({
        table_name: "mpesa_c2b_registration",
        record_id: Number(shortCode),
        action: result.status === "REGISTERED" ? "C2B_REGISTER_URL_SUCCESS" : "C2B_REGISTER_URL_FAILED",
        changed_by: changedBy,
        session_id: sessionId,
        old_data: null,
        new_data: {
          status: result.status,
          responseCode: result.responseCode,
          responseDescription: result.responseDescription,
          environment: this.getEnvironment(),
          shortCode,
        },
      });

      if (result.status !== "REGISTERED") {
        throw new ApiError(502, `Safaricom C2B URL registration failed: ${responseDescription}`);
      }
      return result;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(502, "Unable to submit C2B URL registration to Safaricom");
    }
  }
}

export const c2bRegistrationService = new C2bRegistrationService();

import { NextFunction, Request, Response } from "express";
import { createHmac, timingSafeEqual } from "crypto";
import { ApiError } from "../utils/app-error";

const CALLBACK_SECRET_HEADER = "x-mpesa-callback-secret";
const CALLBACK_SIGNATURE_HEADER = "x-mpesa-signature";

const normalizeIp = (ip: string): string =>
  ip.startsWith("::ffff:") ? ip.slice(7) : ip;

const ipMatches = (sourceIp: string, configuredIp: string): boolean => {
  const source = normalizeIp(sourceIp);
  const configured = configuredIp.trim();

  if (!configured.includes("/")) {
    return source === normalizeIp(configured);
  }

  const [address, prefixText] = configured.split("/");
  const prefix = Number(prefixText);
  if (!Number.isInteger(prefix)) return false;

  const normalizedAddress = normalizeIp(address);
  const sourceParts = source.split(".");
  const addressParts = normalizedAddress.split(".");
  if (prefix < 0 || prefix > 32 || sourceParts.length !== 4 || addressParts.length !== 4) {
    return false;
  }

  const sourceNumber = sourceParts.reduce((value, part) => (value << 8) | Number(part), 0) >>> 0;
  const addressNumber = addressParts.reduce((value, part) => (value << 8) | Number(part), 0) >>> 0;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (sourceNumber & mask) === (addressNumber & mask);
};

const secretsMatch = (provided: unknown, expected: string): boolean => {
  if (typeof provided !== "string") return false;

  const providedBytes = Buffer.from(provided);
  const expectedBytes = Buffer.from(expected);
  return providedBytes.length === expectedBytes.length
    && timingSafeEqual(providedBytes, expectedBytes);
};

const normalizeSignature = (value: string): string => {
  const trimmed = value.trim();
  if (trimmed.startsWith("sha256=")) {
    return trimmed.slice("sha256=".length).trim();
  }
  return trimmed;
};

const callbackSignatureMatches = (
  providedSignature: unknown,
  secret: string,
  rawBody: string,
): boolean => {
  if (typeof providedSignature !== "string") return false;

  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const provided = normalizeSignature(providedSignature);
  return secretsMatch(provided, expected);
};

export const authenticateCallback = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const secret = process.env.MPESA_CALLBACK_SECRET?.trim();
  const fallbackToken = process.env.MPESA_CALLBACK_TOKEN?.trim();
  const allowedIps = (process.env.MPESA_CALLBACK_ALLOWED_IPS || "")
    .split(",")
    .map((ip) => ip.trim())
    .filter(Boolean);

  if (process.env.NODE_ENV === "production" && !secret && !fallbackToken && allowedIps.length === 0) {
    return next(new ApiError(503, "M-Pesa callback authentication is not configured"));
  }

  if (secret) {
    const rawBody = (req as Request & { rawBody?: string }).rawBody
      ?? JSON.stringify(req.body ?? {});

    const signatureHeader = req.get(CALLBACK_SIGNATURE_HEADER);
    const sharedSecretHeader = req.get(CALLBACK_SECRET_HEADER);
    const hasSharedSecretHeader = typeof sharedSecretHeader === "string" && sharedSecretHeader.length > 0;

    if (signatureHeader) {
      if (!callbackSignatureMatches(signatureHeader, secret, rawBody)) {
        return next(new ApiError(401, "Invalid M-Pesa callback authentication"));
      }
    } else if (hasSharedSecretHeader) {
      if (!secretsMatch(sharedSecretHeader, secret)) {
        return next(new ApiError(401, "Invalid M-Pesa callback authentication"));
      }
    } else {
      return next(new ApiError(401, "Invalid M-Pesa callback authentication"));
    }
  } else if (fallbackToken && !secretsMatch(req.get(CALLBACK_SIGNATURE_HEADER), fallbackToken)) {
    return next(new ApiError(401, "Invalid M-Pesa callback authentication"));
  }

  if (allowedIps.length > 0) {
    const sourceIp = normalizeIp(req.socket.remoteAddress || "");
    if (!allowedIps.some((allowedIp) => ipMatches(sourceIp, allowedIp))) {
      return next(new ApiError(401, "M-Pesa callback source is not allowed"));
    }
  }

  return next();
};

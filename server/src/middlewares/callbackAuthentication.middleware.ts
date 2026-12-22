import { NextFunction, Request, Response } from "express";
import { timingSafeEqual } from "crypto";
import { ApiError } from "../utils/app-error";

const CALLBACK_SECRET_HEADER = "x-mpesa-callback-secret";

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

export const authenticateCallback = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const secret = process.env.MPESA_CALLBACK_SECRET?.trim();
  const allowedIps = (process.env.MPESA_CALLBACK_ALLOWED_IPS || "")
    .split(",")
    .map((ip) => ip.trim())
    .filter(Boolean);

  if (process.env.NODE_ENV === "production" && !secret && allowedIps.length === 0) {
    return next(new ApiError(503, "M-Pesa callback authentication is not configured"));
  }

  if (secret && !secretsMatch(req.get(CALLBACK_SECRET_HEADER), secret)) {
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

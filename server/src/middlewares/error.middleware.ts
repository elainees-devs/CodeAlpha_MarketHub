import { Request, Response, NextFunction } from "express";
import { Prisma } from "@prisma/client";
import { isDatabaseUnavailableError } from "../utils";

export const errorHandler = (
  err: any,
  req: Request,
  res: Response,
  _next: NextFunction
) => {
  const dbUnavailable = isDatabaseUnavailableError(err);
  const statusCode = dbUnavailable ? 503 : err.statusCode || 500;
  const timestamp = new Date().toISOString();
  const requestId = res.getHeader("x-request-id");

  const isTest = process.env.NODE_ENV === "test";

  if (!isTest) {
    const logPayload = {
      method: req.method,
      path: req.path,
      statusCode,
      requestId,
      name: err?.name,
      code: err?.code,
      message: err?.message,
    };
    if (statusCode >= 500) {
      console.error(`[${timestamp}] [ERROR]`, logPayload);
    } else {
      console.warn(`[${timestamp}] [WARN]`, logPayload);
    }

    if (process.env.NODE_ENV === "development" && statusCode === 500) {
      if (err?.stack) console.error(err.stack);
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.meta) {
        console.error("Prisma meta:", err.meta);
      }
    }
  }

  const message = dbUnavailable
    ? "Database service unavailable"
    : statusCode === 403
      ? "Access denied"
      : statusCode >= 500
        ? "Internal Server Error"
        : err?.message || "Request failed";

  res.status(statusCode).json({
    success: false,
    message,
    ...(requestId ? { requestId } : {}),
  });
};
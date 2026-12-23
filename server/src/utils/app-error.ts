import { Prisma } from "@prisma/client";

export class ApiError extends Error {
  statusCode: number;
  details?: unknown;

  constructor(statusCode: number, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

export const isDatabaseUnavailableError = (error: unknown): boolean => {
  if (error instanceof Prisma.PrismaClientInitializationError) return true;
  if (error instanceof Prisma.PrismaClientRustPanicError) return true;
  if (error instanceof Prisma.PrismaClientUnknownRequestError) {
    const message = (error.message || "").toLowerCase();
    return message.includes("can't reach database server") || message.includes("connection");
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return ["P1001", "P1002", "P1003", "P1017"].includes(error.code);
  }
  const message = String((error as any)?.message || "").toLowerCase();
  return (
    message.includes("can't reach database server") ||
    message.includes("database server is not reachable") ||
    message.includes("connection refused") ||
    message.includes("timed out fetching a new connection from the connection pool")
  );
};

export const toAppError = (error: unknown, fallbackStatus = 500, fallbackMessage = "An unexpected error occurred"): ApiError => {
  if (error instanceof ApiError) return error;
  if (isDatabaseUnavailableError(error)) {
    return new ApiError(503, "Database service unavailable");
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return new ApiError(400, "Invalid request");
  }
  if (error instanceof Prisma.PrismaClientValidationError) {
    return new ApiError(400, "Invalid request");
  }
  if (error instanceof Error) {
    const status = (error as any).statusCode;
    if (typeof status === "number") return new ApiError(status, error.message);
    return new ApiError(fallbackStatus, fallbackMessage);
  }
  return new ApiError(fallbackStatus, fallbackMessage);
};
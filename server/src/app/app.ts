import "dotenv/config";
import express from "express";
import cors from "cors";
import routes from "../routes";
import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";

const app = express();
const defaultOrigin = "http://localhost:5173";
const allowedOrigins = (process.env.CORS_ORIGIN || defaultOrigin)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// =====================================================
// CORS CONFIG
// =====================================================
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

// =====================================================
// Middleware
// =====================================================
app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: string }).rawBody =
        buf.toString("utf8");
    },
  }),
);
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
  const requestId = String(req.headers["x-request-id"] || randomUUID());
  res.setHeader("x-request-id", requestId);
  (req as express.Request & { requestId: string }).requestId = requestId;
  next();
});

// =====================================================
// API ROOT
// =====================================================
app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    name: "MarketHub API",
    health: "/api/health",
  });
});

// =====================================================
// API PREFIX
// =====================================================
app.get("/api/health", (_req, res) => {
  res.status(200).json({ success: true, status: "healthy" });
});

app.use("/api", routes);

// =====================================================
// ERROR HANDLER
// =====================================================
app.use(
  (
    err: any,
    req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    const isDbUnavailable =
      err instanceof Prisma.PrismaClientInitializationError ||
      err instanceof Prisma.PrismaClientRustPanicError ||
      (err instanceof Prisma.PrismaClientKnownRequestError &&
        ["P1001", "P1002", "P1003", "P1017"].includes(err.code)) ||
      /can't reach database server|database server is not reachable|connection refused/i.test(
        String(err?.message || "")
      );

    const statusCode = isDbUnavailable ? 503 : err?.statusCode || 500;
    const requestId = res.getHeader("x-request-id");

    // Server-side diagnostic log (no secrets/credentials)
    console.error("[api:error]", {
      requestId,
      method: req.method,
      path: req.path,
      statusCode,
      name: err?.name,
      code: err?.code,
      message: err?.message,
    });

    const message = isDbUnavailable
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
  }
);

export default app;
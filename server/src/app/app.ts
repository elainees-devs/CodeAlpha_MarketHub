import "dotenv/config";
import express from "express";
import cors from "cors";
import routes from "../routes";
import { randomUUID } from "crypto";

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
    next: express.NextFunction
  ) => {
    console.error(err);

    const statusCode = err?.statusCode || 500;
    const requestId = res.getHeader("x-request-id");
    res.status(statusCode).json({
      success: false,
      message: statusCode === 403 ? "Access denied" : (err?.message || "An unexpected error occurred"),
      ...(statusCode === 403 ? { requestId, timestamp: new Date().toISOString() } : {}),
    });
  }
);

export default app;
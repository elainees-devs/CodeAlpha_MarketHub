import rateLimit, { ipKeyGenerator } from "express-rate-limit";

/**
 * Public Safaricom callback protection
 * Limits burst callback traffic per source IP while preserving replay/deduplication checks.
 */
export const callbackLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: "Too many callback requests",
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `callback:${ipKeyGenerator(req.ip || "127.0.0.1")}`,
});

/**
 * Rate limiter for token refresh endpoint
 * Limits: 10 requests per 15 minutes per user
 * Prevents brute force token refresh attacks
 */
export const tokenRefreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // Limit each user to 10 refresh requests per windowMs
  message: "Too many token refresh attempts, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    // Use user ID as key instead of IP to properly limit per-user
    const userId = (req as any).user?.id?.toString();
    if (userId) return `user:${userId}`;
    return `ip:${ipKeyGenerator(req.ip || "127.0.0.1")}`;
  },
  skip: (req) => {
    // Skip rate limiting if no authenticated user (middleware will catch)
    return !(req as any).user;
  },
});

/**
 * Rate limiter for login endpoint
 * Limits: 5 requests per 15 minutes per IP
 * Prevents credential brute force attacks
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // Limit each IP to 5 login requests per windowMs
  message: "Too many login attempts, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * Rate limiter for password change endpoint
 * Limits: 3 requests per 1 hour per user
 * Prevents account takeover via password change abuse
 */
export const passwordChangeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3, // Limit each user to 3 password change requests per hour
  message: "Too many password change attempts, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const userId = (req as any).user?.id?.toString();
    if (userId) return `user:${userId}`;
    return `ip:${ipKeyGenerator(req.ip || "127.0.0.1")}`;
  },
  skip: (req) => {
    return !(req as any).user;
  },
});

import rateLimit from "express-rate-limit";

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
    return (req as any).user?.id?.toString() || req.ip || "unknown";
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
    return (req as any).user?.id?.toString() || req.ip || "unknown";
  },
  skip: (req) => {
    return !(req as any).user;
  },
});

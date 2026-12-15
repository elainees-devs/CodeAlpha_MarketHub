import winston from "winston";

/**
 * Token audit logger
 * Logs all sensitive token operations for security auditing
 */
const tokenAuditLogger = winston.createLogger({
  level: "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.File({
      filename: "logs/token-audit.log",
      maxsize: 10485760, // 10MB
      maxFiles: 10,
    }),
    // Also log to console in development
    ...(process.env.NODE_ENV !== "production"
      ? [
          new winston.transports.Console({
            format: winston.format.combine(
              winston.format.colorize(),
              winston.format.simple()
            ),
          }),
        ]
      : []),
  ],
});

export enum TokenAuditAction {
  TOKEN_GENERATED = "TOKEN_GENERATED",
  TOKEN_VERIFIED = "TOKEN_VERIFIED",
  TOKEN_REFRESHED = "TOKEN_REFRESHED",
  TOKEN_REVOKED = "TOKEN_REVOKED",
  LOGOUT = "LOGOUT",
  REFRESH_ATTEMPT_FAILED = "REFRESH_ATTEMPT_FAILED",
  VERIFY_ATTEMPT_FAILED = "VERIFY_ATTEMPT_FAILED",
}

export interface TokenAuditEntry {
  action: TokenAuditAction;
  user_id?: number;
  user_email?: string;
  token_id?: string;
  status: "success" | "failure";
  reason?: string;
  ip_address?: string;
  user_agent?: string;
  timestamp: Date;
}

export const logTokenAudit = (entry: TokenAuditEntry) => {
  tokenAuditLogger.info({
    ...entry,
    timestamp: new Date().toISOString(),
  });
};

export const logTokenAuditError = (entry: TokenAuditEntry) => {
  tokenAuditLogger.error({
    ...entry,
    timestamp: new Date().toISOString(),
  });
};

import jwt, { SignOptions, JwtPayload as JwtStdPayload } from "jsonwebtoken";
import { randomBytes } from "crypto";

export interface JwtPayload extends JwtStdPayload {
  id: number;
  email?: string;
  roles?: string[];
  typ?: string;
  jti?: string;
}

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  throw new Error("JWT_SECRET is not defined in environment variables");
}

const JWT_EXPIRES_IN: SignOptions["expiresIn"] = "1d";

/**
 * Generate a unique token ID using crypto
 */
const generateTokenId = (): string => {
  return randomBytes(16).toString("hex");
};

/**
 * Generate JWT token with enhanced security claims
 * Includes: typ (token type), iat (issued-at), jti (unique token ID)
 */
export const generateToken = (payload: JwtPayload): string => {
  const jti = generateTokenId();

  return jwt.sign(
    {
      typ: "Bearer",
      jti,
      id: payload.id,
      email: payload.email,
      roles: payload.roles,
    },
    JWT_SECRET,
    {
      expiresIn: JWT_EXPIRES_IN,
      issuer: "codealpha-markethub",
      audience: "codealpha-api",
    }
  );
};

/**
 * Verify JWT token and return decoded payload
 * Validates signature, expiration, issuer, and audience
 */
export const verifyToken = (token: string): JwtPayload | null => {
  try {
    return jwt.verify(token, JWT_SECRET, {
      issuer: "codealpha-markethub",
      audience: "codealpha-api",
    }) as JwtPayload;
  } catch (error) {
    return null;
  }
};

/**
 * Extract token ID (jti) from token for database tracking
 */
export const extractTokenId = (token: string): string | null => {
  try {
    const decoded = jwt.decode(token) as JwtPayload;
    return decoded?.jti || null;
  } catch {
    return null;
  }
};

/**
 * Refresh token - DEPRECATED: Do not use
 * @deprecated Use AuthService.refreshToken() instead for database validation
 */
export const refreshToken = (token: string): string | null => {
  console.warn(
    "Warning: refreshToken() utility is deprecated. Use AuthService.refreshToken() instead."
  );
  try {
    const decoded = jwt.verify(token, JWT_SECRET, {
      ignoreExpiration: true,
    }) as JwtPayload;

    return generateToken({
      id: decoded.id,
      email: decoded.email,
      roles: decoded.roles,
    });
  } catch {
    return null;
  }
};
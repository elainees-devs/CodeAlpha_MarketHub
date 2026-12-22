import jwt, { SignOptions, JwtPayload as JwtStdPayload } from "jsonwebtoken";
import { createHash, randomBytes } from "crypto";

export interface JwtPayload extends JwtStdPayload {
  id: number;
  email?: string;
  roles?: string[];
  typ?: "access" | "refresh";
  jti?: string;
  familyId?: string;
}

const JWT_ISSUER = "codealpha-markethub";
const ACCESS_AUDIENCE = "codealpha-api";
const REFRESH_AUDIENCE = "codealpha-refresh";

const getSecret = (name: "JWT_SECRET" | "REFRESH_TOKEN_SECRET"): string => {
  const secret = process.env[name];
  if (!secret) {
    throw new Error(`${name} is not defined in environment variables`);
  }
  return secret;
};

const generateTokenId = (): string => randomBytes(16).toString("hex");

const signToken = (
  payload: JwtPayload,
  type: "access" | "refresh",
): string => {
  const isAccess = type === "access";
  const secret = getSecret(isAccess ? "JWT_SECRET" : "REFRESH_TOKEN_SECRET");
  const expiresIn = (process.env[
    isAccess ? "JWT_EXPIRES_IN" : "REFRESH_TOKEN_EXPIRES_IN"
  ] ?? (isAccess ? "1d" : "7d")) as SignOptions["expiresIn"];

  return jwt.sign(
    {
      typ: type,
      jti: generateTokenId(),
      familyId: type === "refresh" ? payload.familyId : undefined,
      id: payload.id,
      email: payload.email,
      roles: payload.roles,
    },
    secret,
    {
      expiresIn,
      issuer: JWT_ISSUER,
      audience: isAccess ? ACCESS_AUDIENCE : REFRESH_AUDIENCE,
    },
  );
};

const verifyTypedToken = (
  token: string,
  type: "access" | "refresh",
): JwtPayload | null => {
  try {
    const isAccess = type === "access";
    const payload = jwt.verify(
      token,
      getSecret(isAccess ? "JWT_SECRET" : "REFRESH_TOKEN_SECRET"),
      {
        issuer: JWT_ISSUER,
        audience: isAccess ? ACCESS_AUDIENCE : REFRESH_AUDIENCE,
      },
    ) as JwtPayload;

    return payload.typ === type ? payload : null;
  } catch {
    return null;
  }
};

export const generateToken = (payload: JwtPayload): string =>
  signToken(payload, "access");

export const generateRefreshToken = (
  payload: JwtPayload,
  familyId?: string,
): string => signToken({ ...payload, familyId }, "refresh");

export const verifyToken = (token: string): JwtPayload | null =>
  verifyTypedToken(token, "access");

export const verifyRefreshToken = (token: string): JwtPayload | null =>
  verifyTypedToken(token, "refresh");

export const hashRefreshToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

export const extractTokenId = (token: string): string | null => {
  try {
    const decoded = jwt.decode(token) as JwtPayload;
    return decoded?.jti || null;
  } catch {
    return null;
  }
};
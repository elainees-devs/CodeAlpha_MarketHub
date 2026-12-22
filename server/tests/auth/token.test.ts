import jwt from "jsonwebtoken";
import {
  generateRefreshToken,
  generateToken,
  verifyRefreshToken,
  verifyToken,
} from "../../src/utils/token";

const accessSecret = "access-secret-for-tests";
const refreshSecret = "refresh-secret-for-tests";
const issuer = "codealpha-markethub";
const payload = { id: 42, email: "user@example.test", roles: ["CUSTOMER"] };

beforeAll(() => {
  process.env.JWT_SECRET = accessSecret;
  process.env.REFRESH_TOKEN_SECRET = refreshSecret;
});

describe("typed JWT verification", () => {
  it("accepts only access tokens as access credentials", () => {
    const accessToken = generateToken(payload);
    const refreshToken = generateRefreshToken(payload);

    expect(verifyToken(accessToken)?.id).toBe(payload.id);
    expect(verifyToken(refreshToken)).toBeNull();
  });

  it("accepts only refresh tokens as refresh credentials", () => {
    const accessToken = generateToken(payload);
    const refreshToken = generateRefreshToken(payload);

    expect(verifyRefreshToken(refreshToken)?.id).toBe(payload.id);
    expect(verifyRefreshToken(accessToken)).toBeNull();
  });

  it.each([
    ["issuer", { issuer: "unexpected-issuer", audience: "codealpha-api" }],
    ["audience", { issuer, audience: "unexpected-audience" }],
  ])("rejects access tokens with the wrong %s", (_claim, claims) => {
    const token = jwt.sign({ ...payload, typ: "access" }, accessSecret, {
      expiresIn: "5m",
      ...claims,
    });

    expect(verifyToken(token)).toBeNull();
  });

  it("rejects expired access tokens", () => {
    const token = jwt.sign({ ...payload, typ: "access" }, accessSecret, {
      expiresIn: -1,
      issuer,
      audience: "codealpha-api",
    });

    expect(verifyToken(token)).toBeNull();
  });

  it("rejects refresh tokens with the wrong issuer or audience", () => {
    const wrongIssuer = jwt.sign({ ...payload, typ: "refresh" }, refreshSecret, {
      expiresIn: "5m",
      issuer: "unexpected-issuer",
      audience: "codealpha-refresh",
    });
    const wrongAudience = jwt.sign({ ...payload, typ: "refresh" }, refreshSecret, {
      expiresIn: "5m",
      issuer,
      audience: "codealpha-api",
    });

    expect(verifyRefreshToken(wrongIssuer)).toBeNull();
    expect(verifyRefreshToken(wrongAudience)).toBeNull();
  });
});

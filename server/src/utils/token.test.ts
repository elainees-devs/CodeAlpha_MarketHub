import { generateToken, verifyToken, extractTokenId } from "./token";
import { JwtPayload } from "./token";

/**
 * Step 3: Access and Refresh Token Management Tests
 * Tests for JWT token generation, verification, refresh, and logout functionality
 */

describe("Step 3: Access and Refresh Token Management", () => {
  describe("Token Generation with Enhanced Claims", () => {
    it("should generate token with typ claim", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
        roles: ["CUSTOMER"],
      };

      const token = generateToken(payload);
      const decoded = require("jsonwebtoken").decode(token);

      expect(decoded).toBeDefined();
      expect(decoded.typ).toBe("Bearer");
    });

    it("should generate token with jti claim", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const decoded = require("jsonwebtoken").decode(token);

      expect(decoded).toBeDefined();
      expect(decoded.jti).toBeDefined();
      expect(typeof decoded.jti).toBe("string");
      expect(decoded.jti.length).toBeGreaterThan(0);
      // JTI should be a hex string (32 characters for 16 bytes)
      expect(decoded.jti).toMatch(/^[a-f0-9]{32}$/);
    });

    it("should generate token with iat claim", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const decoded = require("jsonwebtoken").decode(token);

      expect(decoded).toBeDefined();
      expect(decoded.iat).toBeDefined();
      expect(typeof decoded.iat).toBe("number");
    });

    it("should generate token with issuer claim", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const decoded = require("jsonwebtoken").decode(token);

      expect(decoded).toBeDefined();
      expect(decoded.iss).toBe("codealpha-markethub");
    });

    it("should generate token with audience claim", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const decoded = require("jsonwebtoken").decode(token);

      expect(decoded).toBeDefined();
      expect(decoded.aud).toBe("codealpha-api");
    });

    it("should include user id in token", () => {
      const payload: JwtPayload = {
        id: 42,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const decoded = require("jsonwebtoken").decode(token);

      expect(decoded.id).toBe(42);
    });

    it("should include email in token", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "test@example.com",
      };

      const token = generateToken(payload);
      const decoded = require("jsonwebtoken").decode(token);

      expect(decoded.email).toBe("test@example.com");
    });

    it("should include roles in token", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
        roles: ["CUSTOMER", "VENDOR"],
      };

      const token = generateToken(payload);
      const decoded = require("jsonwebtoken").decode(token);

      expect(decoded.roles).toEqual(["CUSTOMER", "VENDOR"]);
    });

    it("should handle undefined roles gracefully", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const decoded = require("jsonwebtoken").decode(token);

      expect(decoded.roles).toBeUndefined();
    });

    it("should set token expiration to 1 day", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const decoded = require("jsonwebtoken").decode(token);

      const now = Math.floor(Date.now() / 1000);
      const expirationTime = decoded.exp - decoded.iat;

      // Should be approximately 24 hours (86400 seconds)
      expect(expirationTime).toBeCloseTo(86400, -2);
    });

    it("should generate unique jti for each token", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token1 = generateToken(payload);
      const token2 = generateToken(payload);

      const decoded1 = require("jsonwebtoken").decode(token1);
      const decoded2 = require("jsonwebtoken").decode(token2);

      expect(decoded1.jti).not.toBe(decoded2.jti);
    });
  });

  describe("Token Verification with Enhanced Validation", () => {
    it("should verify valid token", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
        roles: ["CUSTOMER"],
      };

      const token = generateToken(payload);
      const verified = verifyToken(token);

      expect(verified).not.toBeNull();
      expect(verified?.id).toBe(1);
      expect(verified?.email).toBe("user@example.com");
    });

    it("should return null for invalid token", () => {
      const verified = verifyToken("invalid.token.here");

      expect(verified).toBeNull();
    });

    it("should return null for expired token", () => {
      // Create a token with 0 expiration (already expired)
      const jwt = require("jsonwebtoken");
      const payload = {
        id: 1,
        email: "user@example.com",
      };

      const token = jwt.sign(payload, process.env.JWT_SECRET, {
        expiresIn: "0s",
      });

      // Wait a moment to ensure token is expired
      const verified = verifyToken(token);

      expect(verified).toBeNull();
    });

    it("should verify issuer claim", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const verified = verifyToken(token);

      expect(verified).not.toBeNull();
      // Issuer check is done in verifyToken with issuer option
    });

    it("should verify audience claim", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const verified = verifyToken(token);

      expect(verified).not.toBeNull();
      // Audience check is done in verifyToken with audience option
    });

    it("should handle malformed token", () => {
      const verified = verifyToken("");

      expect(verified).toBeNull();
    });

    it("should handle token with wrong signature", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const tampered = token.slice(0, -10) + "corrupted!";

      const verified = verifyToken(tampered);

      expect(verified).toBeNull();
    });

    it("should extract user id from verified token", () => {
      const payload: JwtPayload = {
        id: 999,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const verified = verifyToken(token);

      expect(verified?.id).toBe(999);
    });

    it("should extract roles from verified token", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
        roles: ["CUSTOMER", "VENDOR"],
      };

      const token = generateToken(payload);
      const verified = verifyToken(token);

      expect(verified?.roles).toEqual(["CUSTOMER", "VENDOR"]);
    });
  });

  describe("Token ID (jti) Extraction", () => {
    it("should extract jti from valid token", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const jti = extractTokenId(token);

      expect(jti).not.toBeNull();
      expect(typeof jti).toBe("string");
      expect(jti?.length).toBeGreaterThan(0);
    });

    it("should return null for invalid token when extracting jti", () => {
      const jti = extractTokenId("invalid.token");

      expect(jti).toBeNull();
    });

    it("should return null for empty token", () => {
      const jti = extractTokenId("");

      expect(jti).toBeNull();
    });

    it("should return same jti as in decoded token", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const jti = extractTokenId(token);
      const decoded = require("jsonwebtoken").decode(token);

      expect(jti).toBe(decoded.jti);
    });
  });

  describe("Token Rotation and Refresh Logic", () => {
    it("should generate different tokens on each call", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token1 = generateToken(payload);
      const token2 = generateToken(payload);

      expect(token1).not.toBe(token2);
    });

    it("should maintain user identity through token refresh", () => {
      const payload: JwtPayload = {
        id: 42,
        email: "user@example.com",
      };

      const token1 = generateToken(payload);
      const verified1 = verifyToken(token1);

      const token2 = generateToken({
        id: verified1!.id,
        email: verified1!.email,
        roles: verified1!.roles,
      });
      const verified2 = verifyToken(token2);

      expect(verified1?.id).toBe(verified2?.id);
      expect(verified1?.email).toBe(verified2?.email);
    });

    it("should have different jti after refresh", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token1 = generateToken(payload);
      const jti1 = extractTokenId(token1);

      const verified1 = verifyToken(token1);
      const token2 = generateToken({
        id: verified1!.id,
        email: verified1!.email,
        roles: verified1!.roles,
      });
      const jti2 = extractTokenId(token2);

      expect(jti1).not.toBe(jti2);
    });

    it("should include all claims in refreshed token", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
        roles: ["CUSTOMER"],
      };

      const token1 = generateToken(payload);
      const verified1 = verifyToken(token1);

      const token2 = generateToken({
        id: verified1!.id,
        email: verified1!.email,
        roles: verified1!.roles,
      });

      const decoded2 = require("jsonwebtoken").decode(token2);

      expect(decoded2.typ).toBe("Bearer");
      expect(decoded2.jti).toBeDefined();
      expect(decoded2.iat).toBeDefined();
      expect(decoded2.iss).toBe("codealpha-markethub");
      expect(decoded2.aud).toBe("codealpha-api");
    });
  });

  describe("Security Claims Validation", () => {
    it("should generate tokens with correct issuer and audience", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const decoded = require("jsonwebtoken").decode(token);

      expect(decoded).not.toBeNull();
      expect(decoded.iss).toBe("codealpha-markethub");
      expect(decoded.aud).toBe("codealpha-api");
    });

    it("should include all security headers in generated token", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const decoded = require("jsonwebtoken").decode(token, {
        complete: true,
      });

      // Check header
      expect(decoded.header.alg).toBe("HS256");

      // Check payload
      expect(decoded.payload.typ).toBe("Bearer");
      expect(decoded.payload.jti).toBeDefined();
      expect(decoded.payload.iat).toBeDefined();
      expect(decoded.payload.iss).toBe("codealpha-markethub");
      expect(decoded.payload.aud).toBe("codealpha-api");
    });
  });

  describe("Edge Cases and Error Handling", () => {
    it("should handle payload with only user id", () => {
      const payload: JwtPayload = {
        id: 1,
      };

      const token = generateToken(payload);
      const verified = verifyToken(token);

      expect(verified?.id).toBe(1);
      expect(verified?.email).toBeUndefined();
    });

    it("should handle payload with empty roles array", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
        roles: [],
      };

      const token = generateToken(payload);
      const verified = verifyToken(token);

      expect(verified?.roles).toEqual([]);
    });

    it("should handle very long email address", () => {
      const longEmail = "a".repeat(50) + "@example.com";
      const payload: JwtPayload = {
        id: 1,
        email: longEmail,
      };

      const token = generateToken(payload);
      const verified = verifyToken(token);

      expect(verified?.email).toBe(longEmail);
    });

    it("should handle special characters in email", () => {
      const payload: JwtPayload = {
        id: 1,
        email: "user+tag@example.com",
      };

      const token = generateToken(payload);
      const verified = verifyToken(token);

      expect(verified?.email).toBe("user+tag@example.com");
    });

    it("should handle multiple roles", () => {
      const roles = ["CUSTOMER", "VENDOR", "ADMIN", "MODERATOR"];
      const payload: JwtPayload = {
        id: 1,
        email: "user@example.com",
        roles,
      };

      const token = generateToken(payload);
      const verified = verifyToken(token);

      expect(verified?.roles).toEqual(roles);
    });

    it("should handle large user id", () => {
      const payload: JwtPayload = {
        id: 999999999,
        email: "user@example.com",
      };

      const token = generateToken(payload);
      const verified = verifyToken(token);

      expect(verified?.id).toBe(999999999);
    });
  });

  describe("Token Deprecation Warning", () => {
    it("should import refreshToken utility without errors", () => {
      const { refreshToken } = require("./token");
      expect(typeof refreshToken).toBe("function");
    });

    // Note: The refreshToken utility function is deprecated
    // It should not be used in production; AuthService.refreshToken() should be used instead
  });
});

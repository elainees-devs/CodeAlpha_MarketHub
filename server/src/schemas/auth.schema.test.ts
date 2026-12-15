import { ChangePasswordSchema, LoginSchema, RegisterSchema } from '../schemas/auth.schema';
import { ZodError } from 'zod';

describe('Auth Schemas - Step 1 Validation', () => {
  describe('ChangePasswordSchema - Password Strength', () => {
    describe('Valid passwords', () => {
      const validPasswords = [
        'MyPassword1',
        'SecurePass99',
        'Welcome2024',
        'TestPass123',
        'Aa123456789',
        'PASSWORD123abc',
        'AbC123xYz789',
      ];

      validPasswords.forEach((password) => {
        it(`should accept strong password: "${password}"`, () => {
          const result = ChangePasswordSchema.safeParse({ new_password: password });
          expect(result.success).toBe(true);
        });
      });
    });

    it('should reject password without uppercase: "password1"', () => {
      const result = ChangePasswordSchema.safeParse({ new_password: 'password1' });
      expect(result.success).toBe(false);
      if (!result.success) {
        // Check that at least one issue is about uppercase
        expect(result.error.issues.some(i => i.message.includes('uppercase'))).toBe(true);
      }
    });

    it('should reject password without uppercase: "pass123"', () => {
      const result = ChangePasswordSchema.safeParse({ new_password: 'pass123' });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some(i => i.message.includes('uppercase'))).toBe(true);
      }
    });

    it('should reject password without uppercase: "welcome2024"', () => {
      const result = ChangePasswordSchema.safeParse({ new_password: 'welcome2024' });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some(i => i.message.includes('uppercase'))).toBe(true);
      }
    });

    describe('Invalid passwords - missing lowercase', () => {
      const weakPasswords = ['PASSWORD1', 'PASS123', 'WELCOME2024'];

      weakPasswords.forEach((password) => {
        it(`should reject password without lowercase: "${password}"`, () => {
          const result = ChangePasswordSchema.safeParse({ new_password: password });
          expect(result.success).toBe(false);
          if (!result.success) {
            expect(result.error.issues.some(i => i.message.includes('lowercase'))).toBe(true);
          }
        });
      });
    });

    describe('Invalid passwords - missing number', () => {
      const weakPasswords = ['Password', 'Secure', 'Welcome'];

      weakPasswords.forEach((password) => {
        it(`should reject password without number: "${password}"`, () => {
          const result = ChangePasswordSchema.safeParse({ new_password: password });
          expect(result.success).toBe(false);
          if (!result.success) {
            expect(result.error.issues.some(i => i.message.includes('number'))).toBe(true);
          }
        });
      });
    });

    describe('Invalid passwords - too short', () => {
      const shortPasswords = ['Pass1', 'Aa1', 'P1'];

      shortPasswords.forEach((password) => {
        it(`should reject too short password: "${password}"`, () => {
          const result = ChangePasswordSchema.safeParse({ new_password: password });
          expect(result.success).toBe(false);
          if (!result.success) {
            expect(result.error.issues.some(i => i.message.includes('8 characters'))).toBe(true);
          }
        });
      });
    });

    describe('Edge cases', () => {
      it('should reject empty password', () => {
        const result = ChangePasswordSchema.safeParse({ new_password: '' });
        expect(result.success).toBe(false);
      });

      it('should reject missing field', () => {
        const result = ChangePasswordSchema.safeParse({});
        expect(result.success).toBe(false);
      });

      it('should reject null', () => {
        const result = ChangePasswordSchema.safeParse({ new_password: null });
        expect(result.success).toBe(false);
      });

      it('should accept exactly 8 characters with all requirements', () => {
        const result = ChangePasswordSchema.safeParse({ new_password: 'Passw0rd' });
        expect(result.success).toBe(true);
      });

      it('should accept password with special characters', () => {
        const result = ChangePasswordSchema.safeParse({ new_password: 'P@ssw0rd!123' });
        expect(result.success).toBe(true);
      });

      it('should accept very long password', () => {
        const longPassword = 'VeryLongPassword123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        const result = ChangePasswordSchema.safeParse({ new_password: longPassword });
        expect(result.success).toBe(true);
      });
    });

    describe('Common weak passwords that should be rejected', () => {
      const commonWeak = [
        'password123',
        '12345678',
        'qwerty123',
        'password1',
        'admin123',
        'letmein1',
        'welcome1',
        'pass1234',
      ];

      commonWeak.forEach((password) => {
        it(`should reject common weak password: "${password}"`, () => {
          const result = ChangePasswordSchema.safeParse({ new_password: password });
          expect(result.success).toBe(false);
        });
      });
    });
  });

  describe('LoginSchema', () => {
    it('should accept valid login credentials', () => {
      const result = LoginSchema.safeParse({
        email: 'user@example.com',
        password: 'password123',
      });
      expect(result.success).toBe(true);
    });

    it('should reject invalid email', () => {
      const result = LoginSchema.safeParse({
        email: 'invalid-email',
        password: 'password123',
      });
      expect(result.success).toBe(false);
    });

    it('should reject short password', () => {
      const result = LoginSchema.safeParse({
        email: 'user@example.com',
        password: 'short',
      });
      expect(result.success).toBe(false);
    });
  });

  describe('RegisterSchema', () => {
    it('should accept valid registration data', () => {
      const result = RegisterSchema.safeParse({
        name: 'John Doe',
        email: 'john@example.com',
        password: 'password123',
      });
      expect(result.success).toBe(true);
    });

    it('should reject short name', () => {
      const result = RegisterSchema.safeParse({
        name: 'Jo',
        email: 'john@example.com',
        password: 'password123',
      });
      expect(result.success).toBe(false);
    });

    it('should reject invalid email', () => {
      const result = RegisterSchema.safeParse({
        name: 'John Doe',
        email: 'invalid-email',
        password: 'password123',
      });
      expect(result.success).toBe(false);
    });

    it('should reject short password', () => {
      const result = RegisterSchema.safeParse({
        name: 'John Doe',
        email: 'john@example.com',
        password: 'short',
      });
      expect(result.success).toBe(false);
    });
  });
});

import { describe, expect, it } from 'vitest';
import {
  EmailFieldSchema,
  PasswordSignUpSchema,
  PhoneFieldSchema,
  ResetPasswordSchema,
  VerifyCodeSchema,
} from './schemas';

function messageOf(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.success ? null : (result.error?.issues[0]?.message ?? null);
}

describe('auth form schemas', () => {
  it('normalises e-mail addresses and explains bad ones with catalog keys', () => {
    expect(EmailFieldSchema.parse('  Asha.Verma@Example.COM ')).toBe('asha.verma@example.com');
    expect(messageOf(EmailFieldSchema.safeParse(''))).toBe('EMAIL_REQUIRED');
    expect(messageOf(EmailFieldSchema.safeParse('asha@'))).toBe('EMAIL_INVALID');
  });

  it('accepts Indian mobile numbers in E.164 and rejects landline-like ones', () => {
    expect(PhoneFieldSchema.safeParse('+919876543210').success).toBe(true);
    expect(messageOf(PhoneFieldSchema.safeParse('+911234567890'))).toBe('PHONE_INVALID');
    expect(messageOf(PhoneFieldSchema.safeParse('+9198765'))).toBe('PHONE_INVALID');
    expect(messageOf(PhoneFieldSchema.safeParse(''))).toBe('PHONE_REQUIRED');
  });

  it('requires the terms but leaves marketing consent optional', () => {
    const base = {
      displayName: 'Asha',
      email: 'asha@example.com',
      password: 'chai-and-biscuits',
      marketingConsent: false,
      next: null,
    };
    expect(PasswordSignUpSchema.safeParse({ ...base, acceptTerms: true }).success).toBe(true);
    const refused = PasswordSignUpSchema.safeParse({ ...base, acceptTerms: false });
    expect(refused.success).toBe(false);
    expect(refused.error?.issues).toEqual([
      expect.objectContaining({ path: ['acceptTerms'], message: 'TERMS_REQUIRED' }),
    ]);
  });

  it('follows the contract password rule (8 to 72 characters)', () => {
    const short = PasswordSignUpSchema.safeParse({
      displayName: 'Asha',
      email: 'asha@example.com',
      password: 'short',
      marketingConsent: false,
      acceptTerms: true,
      next: null,
    });
    expect(short.error?.issues[0]?.message).toBe('PASSWORD_RULES');
  });

  it('flags a mismatched confirmation on the confirmation field', () => {
    const result = ResetPasswordSchema.safeParse({
      password: 'chai-and-biscuits',
      confirmPassword: 'chai-and-biscuit',
    });
    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['confirmPassword'], message: 'PASSWORDS_DIFFERENT' }),
    ]);
  });

  it('wants exactly six digits for a code', () => {
    expect(VerifyCodeSchema.safeParse({ code: '123456' }).success).toBe(true);
    expect(messageOf(VerifyCodeSchema.safeParse({ code: '12345a' }))).toBe('CODE_INVALID');
  });
});

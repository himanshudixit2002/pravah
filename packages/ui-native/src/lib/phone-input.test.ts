import { describe, expect, it } from 'vitest';
import { formatNationalDigits, phoneFromDigits, sanitizePhoneDigits } from './phone-input';

describe('phone input', () => {
  it('keeps digits and caps length', () => {
    expect(sanitizePhoneDigits('98765-43210-99')).toBe('9876543210');
    expect(sanitizePhoneDigits('+91 98765')).toBe('9198765');
  });
  it('formats partial numbers', () => {
    expect(formatNationalDigits('98765')).toBe('98765');
    expect(formatNationalDigits('987654')).toBe('98765 4');
  });
  it('validates through the kernel', () => {
    expect(phoneFromDigits('9876543210')?.e164).toBe('+919876543210');
    expect(phoneFromDigits('1234567890')).toBeNull();
    expect(phoneFromDigits('')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { otpActiveIndex, otpCells, sanitizeOtp } from './otp';

describe('otp', () => {
  it('sanitizes pasted codes', () => {
    expect(sanitizeOtp('123-456', 6)).toBe('123456');
    expect(sanitizeOtp('1234567', 6)).toBe('123456');
    expect(sanitizeOtp('ab', 4)).toBe('');
  });
  it('builds cells and the active index', () => {
    expect(otpCells('12', 4)).toEqual(['1', '2', '', '']);
    expect(otpActiveIndex('12', 4)).toBe(2);
    expect(otpActiveIndex('1234', 4)).toBe(3);
    expect(otpActiveIndex('', 4)).toBe(0);
  });
});

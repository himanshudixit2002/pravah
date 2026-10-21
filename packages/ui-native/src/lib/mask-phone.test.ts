import { describe, expect, it } from 'vitest';
import { maskPhone } from './mask-phone';

describe('maskPhone', () => {
  it('masks valid Indian numbers through the kernel', () => {
    expect(maskPhone('9876543210')).toBe('+91 98XXX XX210');
    expect(maskPhone('+91 98765 43210')).toBe('+91 98XXX XX210');
  });
  it('never leaks invalid input', () => {
    expect(maskPhone('12345')).toBe('XX345');
    expect(maskPhone('12')).toBe('XX');
    expect(maskPhone('')).toBe('');
  });
});

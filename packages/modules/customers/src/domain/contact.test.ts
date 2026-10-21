import { describe, expect, it } from 'vitest';
import { emailContact, maskContact, parseContact, phoneContact, sameContact } from './contact';

describe('contacts', () => {
  it('detects and normalises', () => {
    expect(parseContact(' 98765-43210 ')).toEqual({
      ok: true,
      value: { type: 'phone', value: '+919876543210' },
    });
    expect(parseContact('Ravi@Example.COM')).toEqual({
      ok: true,
      value: { type: 'email', value: 'ravi@example.com' },
    });
    expect(parseContact('98765 43210', 'email').ok).toBe(false);
    expect(parseContact('   ').ok).toBe(false);
    expect(parseContact('+14155552671').ok).toBe(true);
    expect(phoneContact('abc').ok).toBe(false);
    expect(emailContact('x@').ok).toBe(false);
  });

  it('masks', () => {
    expect(maskContact({ type: 'phone', value: '+919876543210' })).toBe('+91 98XXX XX210');
    expect(maskContact({ type: 'email', value: 'ravi@example.com' })).toBe('ra•••@example.com');
    expect(maskContact({ type: 'phone', value: 'garbage' })).toBe('garXXXX');
    expect(maskContact({ type: 'email', value: 'garbage' })).toBe('•••');
  });

  it('compares', () => {
    expect(sameContact({ type: 'phone', value: 'a' }, { type: 'phone', value: 'a' })).toBe(true);
    expect(sameContact({ type: 'phone', value: 'a' }, { type: 'email', value: 'a' })).toBe(false);
  });
});

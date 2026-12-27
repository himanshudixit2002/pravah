import { describe, expect, it } from 'vitest';
import { assuranceLevelOf, needsSecondFactor } from './assurance';

const token = (claims: Record<string, unknown>) =>
  ['header', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'signature'].join('.');

describe('assurance level', () => {
  it('reads the aal claim of an access token', () => {
    expect(assuranceLevelOf(token({ sub: 'u1', aal: 'aal1' }))).toBe('aal1');
    expect(assuranceLevelOf(token({ sub: 'u1', aal: 'aal2', name: 'प्रवाह ~~~' }))).toBe('aal2');
  });

  it('returns null for tokens without a readable claim', () => {
    expect(assuranceLevelOf(token({ sub: 'u1' }))).toBeNull();
    expect(assuranceLevelOf('not-a-jwt')).toBeNull();
    expect(assuranceLevelOf('a.%%%.c')).toBeNull();
  });

  it('asks for the second factor only when one is enrolled and not yet answered', () => {
    const aal1 = token({ aal: 'aal1' });
    const aal2 = token({ aal: 'aal2' });
    expect(needsSecondFactor({ accessToken: aal1, user: { mfaEnrolled: true } })).toBe(true);
    expect(needsSecondFactor({ accessToken: aal2, user: { mfaEnrolled: true } })).toBe(false);
    expect(needsSecondFactor({ accessToken: aal1, user: { mfaEnrolled: false } })).toBe(false);
  });
});

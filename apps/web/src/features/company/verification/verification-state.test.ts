import { describe, expect, it } from 'vitest';
import { verificationState } from './verification-state';

describe('verificationState', () => {
  it('prefers the verified badge, then the latest request', () => {
    expect(verificationState('2026-10-01T00:00:00Z', { status: 'pending' })).toBe('verified');
    expect(verificationState(null, { status: 'pending' })).toBe('pending');
    expect(verificationState(null, { status: 'rejected' })).toBe('rejected');
    expect(verificationState(null, { status: 'approved' })).toBe('none');
    expect(verificationState(null, null)).toBe('none');
  });
});

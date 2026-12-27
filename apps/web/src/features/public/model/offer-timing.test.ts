import { describe, expect, it } from 'vitest';
import { offerTiming } from './offer-timing';

const now = new Date('2026-10-26T12:00:00Z');

describe('offer timing', () => {
  it('is upcoming before the start', () => {
    expect(offerTiming({ startsAt: '2026-10-27T00:00:00Z', endsAt: null }, now)).toBe('upcoming');
  });

  it('is live from the start until the end, or forever without an end', () => {
    expect(offerTiming({ startsAt: '2026-10-26T12:00:00Z', endsAt: '2026-10-26T12:00:01Z' }, now)).toBe('live');
    expect(offerTiming({ startsAt: '2026-01-01T00:00:00Z', endsAt: null }, now)).toBe('live');
  });

  it('has ended at the end instant', () => {
    expect(offerTiming({ startsAt: '2026-10-01T00:00:00Z', endsAt: '2026-10-26T12:00:00Z' }, now)).toBe('ended');
  });
});

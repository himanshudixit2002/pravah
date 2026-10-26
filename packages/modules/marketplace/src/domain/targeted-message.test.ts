import { asId, type CustomerId, type UserId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  SEGMENT_COOLDOWN_MS,
  TARGETED_MESSAGE_WEEKLY_CAP,
  capWindowStart,
  checkSegmentCooldown,
  followerSummary,
  selectRecipients,
  type AudienceCandidate,
} from './targeted-message';

const customer = (n: number) => asId<'CustomerId'>(`cccccccc-0000-4000-8000-00000000000${n}`);
const user = (n: number) => asId<'UserId'>(`dddddddd-0000-4000-8000-00000000000${n}`);
const NOW = new Date('2026-10-26T09:00:00.000Z');

describe('selectRecipients (consent, linked account, weekly cap of 2)', () => {
  it('skips customers without consent, without an account, or already at the cap', () => {
    const candidates: AudienceCandidate[] = [
      { customerId: customer(1), userId: user(1), marketingConsent: true },
      { customerId: customer(2), userId: user(2), marketingConsent: false },
      { customerId: customer(3), userId: null, marketingConsent: true },
      { customerId: customer(4), userId: user(4), marketingConsent: true },
      { customerId: customer(5), userId: user(5), marketingConsent: true },
      { customerId: customer(1), userId: user(1), marketingConsent: true },
    ];
    const sent = new Map<CustomerId, number>([
      [customer(4), 2],
      [customer(5), 1],
    ]);
    const selection = selectRecipients(candidates, sent);
    expect(selection.recipients).toEqual([
      { customerId: customer(1), userId: user(1) },
      { customerId: customer(5), userId: user(5) },
    ]);
    expect(selection.summary).toEqual({
      candidates: 5,
      recipients: 2,
      skippedNoConsent: 1,
      skippedNotLinked: 1,
      skippedCapped: 1,
    });
  });

  it('never selects a customer at or over the cap, and accounts for every candidate', () => {
    const candidate = fc.record({
      n: fc.integer({ min: 1, max: 9 }),
      linked: fc.boolean(),
      consent: fc.boolean(),
      sent: fc.integer({ min: 0, max: 4 }),
    });
    fc.assert(
      fc.property(fc.array(candidate, { maxLength: 30 }), (rows) => {
        const unique = [...new Map(rows.map((r) => [r.n, r])).values()];
        const candidates = unique.map((r) => ({
          customerId: customer(r.n),
          userId: r.linked ? user(r.n) : (null as UserId | null),
          marketingConsent: r.consent,
        }));
        const sent = new Map(unique.map((r) => [customer(r.n), r.sent]));
        const { recipients, summary } = selectRecipients(candidates, sent);
        for (const r of recipients) {
          expect(sent.get(r.customerId) ?? 0).toBeLessThan(TARGETED_MESSAGE_WEEKLY_CAP);
        }
        expect(
          summary.recipients +
            summary.skippedCapped +
            summary.skippedNoConsent +
            summary.skippedNotLinked,
        ).toBe(summary.candidates);
      }),
    );
  });

  it('measures the window as the last seven days', () => {
    expect(capWindowStart(NOW).toISOString()).toBe('2026-10-19T09:00:00.000Z');
    expect(followerSummary(12)).toEqual({
      candidates: 12,
      recipients: 12,
      skippedNoConsent: 0,
      skippedNotLinked: 0,
      skippedCapped: 0,
    });
  });
});

describe('checkSegmentCooldown', () => {
  it('allows the first message and the next one after an hour', () => {
    expect(checkSegmentCooldown(null, NOW).ok).toBe(true);
    const earlier = new Date(NOW.getTime() - SEGMENT_COOLDOWN_MS);
    expect(checkSegmentCooldown(earlier, NOW).ok).toBe(true);
  });

  it('refuses within the hour and says when to retry', () => {
    const last = new Date(NOW.getTime() - 10 * 60_000);
    const refused = checkSegmentCooldown(last, NOW);
    expect(!refused.ok && refused.error.code).toBe('MARKETPLACE_SEGMENT_COOLDOWN');
    expect(!refused.ok && refused.error.details.retryAfter).toBe('2026-10-26T09:50:00.000Z');
  });
});

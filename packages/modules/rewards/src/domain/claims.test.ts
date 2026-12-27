import { asId, type UserId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  AUTO_MATCH_ACTOR,
  claimApprovedEvent,
  claimStatusMachine,
  claimSubmittedEvent,
  decideClaim,
  initialClaimStatus,
  type ClaimProps,
} from './claim';
import { CUSTOMER, NOW, ORG, inr } from './fixtures';
import { DEFAULT_RISK_THRESHOLDS, RISK_WEIGHTS, scoreClaim, type RiskInput } from './risk';
import { BUCKET_MS, bucketStart, claimVelocityKeys, limitFor, windowStart, DEFAULT_VELOCITY_LIMITS } from './velocity';

const REVIEWER: UserId = asId<'UserId'>('12121212-1212-4212-8212-121212121212');

function claim(overrides: Partial<ClaimProps> = {}): ClaimProps {
  return {
    id: asId('34343434-3434-4434-8434-343434343434'),
    organizationId: ORG,
    customerId: CUSTOMER,
    userId: asId<'UserId'>('56565656-5656-4656-8656-565656565656'),
    campaignId: null,
    method: 'external_upload',
    invoiceId: null,
    invoiceNumber: 'A-101',
    invoiceAmount: inr(1500),
    invoiceDate: '2026-03-30',
    fingerprint: 'f'.repeat(64),
    fileIds: [],
    status: 'under_review',
    riskScore: 30,
    riskFactors: [],
    reviewerId: null,
    decisionReason: null,
    submittedAt: NOW,
    decidedAt: null,
    deviceId: null,
    ip: null,
    importedSaleId: null,
    version: 1,
    ...overrides,
  };
}

describe('claim status machine', () => {
  it('has the documented edges and terminal decisions', () => {
    expect(claimStatusMachine.edges().map(([f, e, t]) => `${f}-${e}->${t}`)).toEqual([
      'submitted-route_to_review->under_review',
      'submitted-auto_match->auto_matched',
      'submitted-approve->approved',
      'submitted-reject->rejected',
      'under_review-approve->approved',
      'under_review-reject->rejected',
      'under_review-auto_match->auto_matched',
    ]);
    for (const s of ['approved', 'rejected', 'auto_matched'] as const) expect(claimStatusMachine.isTerminal(s)).toBe(true);
  });

  it('auto-matches only verified, low-risk claims', () => {
    expect(initialClaimStatus(true, 10)).toBe('auto_matched');
    expect(initialClaimStatus(true, 60)).toBe('under_review');
    expect(initialClaimStatus(false, 0)).toBe('under_review');
  });
});

describe('decideClaim', () => {
  it('approves with the reviewer and emits ClaimApproved', () => {
    const decided = decideClaim(claim(), { decision: 'approve', reason: ' looks fine ' }, REVIEWER, NOW);
    expect(decided.ok && decided.value.claim).toMatchObject({ status: 'approved', reviewerId: REVIEWER, decisionReason: 'looks fine', version: 2 });
    expect(decided.ok && decided.value.events[0]).toMatchObject({ name: 'ClaimApproved', payload: { approvedBy: REVIEWER } });
  });

  it('rejects only with a reason and emits ClaimRejected with it', () => {
    const missing = decideClaim(claim(), { decision: 'reject', reason: ' x ' }, REVIEWER, NOW);
    expect(!missing.ok && missing.error.code).toBe('CLAIM_REASON_REQUIRED');
    const rejected = decideClaim(claim(), { decision: 'reject', reason: 'Invoice is unreadable' }, REVIEWER, NOW);
    expect(rejected.ok && rejected.value.events[0]).toMatchObject({
      name: 'ClaimRejected',
      payload: { reason: 'Invoice is unreadable', rejectedBy: REVIEWER, rejectedAt: NOW.toISOString() },
    });
  });

  it('auto-matches from a sales import as the system', () => {
    const matched = decideClaim(claim(), { decision: 'auto_match', importedSaleId: asId('78787878-7878-4878-8878-787878787878') }, null, NOW);
    expect(matched.ok && matched.value.claim).toMatchObject({ status: 'auto_matched', reviewerId: null });
    expect(matched.ok && matched.value.events[0]?.payload).toMatchObject({ approvedBy: AUTO_MATCH_ACTOR });
  });

  it('refuses a second decision', () => {
    const twice = decideClaim(claim({ status: 'approved' }), { decision: 'reject', reason: 'changed my mind' }, REVIEWER, NOW);
    expect(!twice.ok && twice.error.code).toBe('CLAIM_ALREADY_DECIDED');
  });

  it('builds the submission event with the review flag', () => {
    expect(claimSubmittedEvent(claim()).payload).toMatchObject({ method: 'external_upload', requiresReview: true, riskScore: 30 });
    expect(claimSubmittedEvent(claim({ status: 'auto_matched' })).payload.requiresReview).toBe(false);
    expect(claimApprovedEvent(claim({ status: 'auto_matched' })).payload.approvedBy).toBe(AUTO_MATCH_ACTOR);
  });
});

const quiet: RiskInput = {
  method: 'invoice_qr',
  verified: true,
  customerClaimsLastHour: 0,
  customerClaimsLastDay: 0,
  deviceClaimsLastDay: 0,
  ipClaimsLastDay: 0,
  blocklistHits: [],
  fingerprintSeenElsewhere: false,
  invoiceAgeDays: 0,
  amountMinor: 100_000n,
  deviceKnown: true,
};

describe('scoreClaim', () => {
  it('scores a verified, quiet claim at zero', () => {
    expect(scoreClaim(quiet)).toEqual({ score: 0, factors: [], requiresReview: false });
  });

  it('explains every factor with its points', () => {
    const keys = (input: Partial<RiskInput>) => scoreClaim({ ...quiet, ...input }).factors.map((f) => `${f.key}:${f.points}`);
    expect(keys({ blocklistHits: [{ kind: 'phone', value: '+919876543210' }] })).toEqual(['blocklisted:100']);
    expect(keys({ invoiceAgeDays: -2 })).toEqual(['future_invoice:60']);
    expect(keys({ fingerprintSeenElsewhere: true })).toEqual(['duplicate_fingerprint:40']);
    expect(keys({ customerClaimsLastHour: 4 })).toEqual(['customer_velocity_hour:30']);
    expect(keys({ customerClaimsLastDay: 6 })).toEqual(['customer_velocity_day:20']);
    expect(keys({ deviceClaimsLastDay: 6 })).toEqual(['device_velocity:25']);
    expect(keys({ ipClaimsLastDay: 11 })).toEqual(['ip_velocity:20']);
    expect(keys({ method: 'external_upload', verified: false })).toEqual(['unverified_proof:25']);
    expect(keys({ invoiceAgeDays: 45 })).toEqual(['stale_invoice:15']);
    expect(keys({ invoiceAgeDays: 120 })).toEqual(['very_stale_invoice:30']);
    expect(keys({ amountMinor: DEFAULT_RISK_THRESHOLDS.highAmountMinor })).toEqual(['high_amount:10']);
    expect(keys({ deviceKnown: false })).toEqual(['unknown_device:5']);
  });

  it('routes to review at 60 and caps at 100', () => {
    const borderline = scoreClaim({ ...quiet, fingerprintSeenElsewhere: true, customerClaimsLastDay: 6 });
    expect(borderline).toMatchObject({ score: 60, requiresReview: true });
    const awful = scoreClaim({
      ...quiet,
      method: 'external_upload',
      verified: false,
      blocklistHits: [{ kind: 'ip', value: '1.2.3.4' }],
      invoiceAgeDays: -1,
    });
    expect(awful.score).toBe(100);
    expect(awful.factors.reduce((a, f) => a + f.points, 0)).toBeGreaterThan(100);
  });

  it('is monotonic: adding a risk signal never lowers the score (fast-check)', () => {
    fc.assert(
      fc.property(
        fc.record({
          hour: fc.integer({ min: 0, max: 10 }),
          day: fc.integer({ min: 0, max: 30 }),
          device: fc.integer({ min: 0, max: 30 }),
          seen: fc.boolean(),
          age: fc.integer({ min: -5, max: 400 }),
        }),
        (r) => {
          const base = { ...quiet, customerClaimsLastHour: r.hour, customerClaimsLastDay: r.day, deviceClaimsLastDay: r.device, invoiceAgeDays: r.age };
          const score = scoreClaim({ ...base, fingerprintSeenElsewhere: r.seen }).score;
          expect(score).toBeGreaterThanOrEqual(0);
          expect(score).toBeLessThanOrEqual(100);
          expect(scoreClaim({ ...base, fingerprintSeenElsewhere: true }).score).toBeGreaterThanOrEqual(score);
          expect(scoreClaim({ ...base, fingerprintSeenElsewhere: r.seen, blocklistHits: [{ kind: 'user', value: 'u' }] }).score).toBe(100);
        },
      ),
    );
  });

  it('weights stay in the documented range', () => {
    for (const points of Object.values(RISK_WEIGHTS)) expect(points).toBeGreaterThan(0);
  });
});

describe('velocity windows', () => {
  it('buckets by the hour and spans the last day', () => {
    const at = new Date('2026-04-01T09:41:12.345Z');
    expect(bucketStart(at).toISOString()).toBe('2026-04-01T09:00:00.000Z');
    expect(windowStart(at, 24).toISOString()).toBe('2026-03-31T10:00:00.000Z');
    expect(windowStart(at, 2).getTime()).toBe(bucketStart(at).getTime() - BUCKET_MS);
  });

  it('counts the customer always and device and IP when sent', () => {
    expect(claimVelocityKeys('c1', ' dev-1 ', ' 2001:DB8::1 ')).toEqual([
      { scope: 'customer', key: 'c1' },
      { scope: 'device', key: 'dev-1' },
      { scope: 'ip', key: '2001:db8::1' },
    ]);
    expect(claimVelocityKeys('c1', '', null)).toEqual([{ scope: 'customer', key: 'c1' }]);
    expect(limitFor('ip', DEFAULT_VELOCITY_LIMITS)).toBe(60);
    expect(limitFor('device', DEFAULT_VELOCITY_LIMITS)).toBe(20);
  });
});

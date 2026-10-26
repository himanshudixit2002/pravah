import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  planResolution,
  riskSignalMachine,
  validateNewRiskSignal,
  type NewRiskSignal,
  type RiskSignal,
} from './risk-signal';

const ADMIN = WELL_KNOWN.ownerB;
const AT = new Date('2026-06-02T09:00:00.000Z');

const input: NewRiskSignal = {
  organizationId: WELL_KNOWN.organizationA,
  kind: 'claim',
  subjectType: 'claim',
  subjectId: ' 2b2b2b2b-0000-4000-8000-000000000001 ',
  customerId: WELL_KNOWN.customer1,
  score: 72,
  details: { velocity: 5, newDevice: true },
  source: 'rewards',
  dedupeKey: ' claim:2b2b ',
};

function stored(overrides: Partial<RiskSignal> = {}): RiskSignal {
  return {
    id: '3c3c3c3c-0000-4000-8000-000000000001',
    organizationId: WELL_KNOWN.organizationA,
    kind: 'claim',
    subjectType: 'claim',
    subjectId: '2b2b2b2b-0000-4000-8000-000000000001',
    customerId: WELL_KNOWN.customer1,
    score: 72,
    details: {},
    source: 'rewards',
    dedupeKey: null,
    status: 'open',
    resolutionNote: null,
    resolvedBy: null,
    resolvedAt: null,
    createdAt: new Date('2026-06-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('validateNewRiskSignal', () => {
  it('trims ids and keys and fills optional fields', () => {
    const valid = validateNewRiskSignal(input);
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;
    expect(valid.value.subjectId).toBe('2b2b2b2b-0000-4000-8000-000000000001');
    expect(valid.value.dedupeKey).toBe('claim:2b2b');
    const minimal = validateNewRiskSignal({
      ...input,
      customerId: undefined,
      details: undefined,
      dedupeKey: undefined,
    });
    expect(minimal.ok && minimal.value).toMatchObject({
      customerId: null,
      details: {},
      dedupeKey: null,
    });
  });

  it('refuses scores outside 0-100, bad identifiers and oversized details', () => {
    const bad: NewRiskSignal[] = [
      { ...input, score: 101 },
      { ...input, score: 12.5 },
      { ...input, subjectType: 'Claim Row' },
      { ...input, subjectId: '  ' },
      { ...input, source: 'Rewards!' },
      { ...input, details: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`k${i}`, i])) },
      { ...input, dedupeKey: 'x'.repeat(201) },
    ];
    expect(
      bad.map((s) => {
        const r = validateNewRiskSignal(s);
        return r.ok ? 'ok' : r.error.code;
      }),
    ).toEqual(Array(bad.length).fill('VALIDATION_FAILED'));
  });
});

describe('planResolution', () => {
  it('resolves an open signal with a note and RiskSignalResolved', () => {
    const plan = planResolution(stored(), 'resolved', 'Genuine repeat customer', [], ADMIN, AT);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value.resolved).toMatchObject({
      status: 'resolved',
      resolvedBy: ADMIN,
      resolvedAt: AT,
    });
    expect(plan.value.event).toEqual({
      name: 'RiskSignalResolved',
      payload: {
        signalId: '3c3c3c3c-0000-4000-8000-000000000001',
        organizationId: WELL_KNOWN.organizationA,
        kind: 'claim',
        subjectType: 'claim',
        subjectId: '2b2b2b2b-0000-4000-8000-000000000001',
        customerId: WELL_KNOWN.customer1,
        resolution: 'resolved',
        resolvedBy: ADMIN,
        resolvedAt: '2026-06-02T09:00:00.000Z',
      },
    });
  });

  it('blocks only with blocklist entries, and resolves only without them', () => {
    const noEntries = planResolution(stored(), 'blocked', 'Fraud ring', [], ADMIN, AT);
    expect(noEntries.ok || noEntries.error.code).toBe('VALIDATION_FAILED');
    const block = [{ kind: 'device' as const, value: 'dev-1', expiresAt: null }];
    expect(planResolution(stored(), 'blocked', 'Fraud ring', block, ADMIN, AT).ok).toBe(true);
    const extra = planResolution(stored(), 'resolved', 'Fine', block, ADMIN, AT);
    expect(extra.ok || extra.error.code).toBe('VALIDATION_FAILED');
  });

  it('needs a note and an open signal', () => {
    const noNote = planResolution(stored(), 'resolved', ' ', [], ADMIN, AT);
    expect(noNote.ok || noNote.error.code).toBe('ADMIN_REASON_REQUIRED');
    const closed = planResolution(
      stored({ status: 'blocked' }),
      'resolved',
      'Again',
      [],
      ADMIN,
      AT,
    );
    expect(closed.ok || closed.error.code).toBe('ADMIN_RISK_SIGNAL_RESOLVED');
    expect(riskSignalMachine.isTerminal('resolved')).toBe(true);
  });
});

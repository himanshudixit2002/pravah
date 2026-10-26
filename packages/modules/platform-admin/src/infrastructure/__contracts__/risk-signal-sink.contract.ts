import { type ContractSuite } from '@pravah/testing';
import { type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type RiskSignalSink } from '../../domain/ports';
import { type NewRiskSignal } from '../../domain/risk-signal';

export interface RiskSignalSinkFixture {
  readonly sink: RiskSignalSink;
  /** A business the signals may point at (it exists in the adapter's store). */
  readonly organizationId: OrganizationId;
}

function claimSignal(
  organizationId: OrganizationId,
  overrides: Partial<NewRiskSignal> = {},
): NewRiskSignal {
  return {
    organizationId,
    kind: 'claim',
    subjectType: 'claim',
    subjectId: '2b2b2b2b-0000-4000-8000-000000000001',
    score: 75,
    details: { velocity: 5, newDevice: true },
    source: 'rewards',
    dedupeKey: 'claim:2b2b2b2b',
    ...overrides,
  };
}

/** Behaviour every `RiskSignalSink` shares (rewards and engagement record through it). */
export const riskSignalSinkContract: ContractSuite<RiskSignalSinkFixture> = (factory) => {
  it('records an open signal with what the producer sent', async () => {
    const f = await factory();
    const recorded = await f.sink.record(claimSignal(f.organizationId));
    expect(recorded.ok).toBe(true);
    if (!recorded.ok) return;
    expect(recorded.value).toMatchObject({
      organizationId: f.organizationId,
      kind: 'claim',
      subjectType: 'claim',
      score: 75,
      source: 'rewards',
      dedupeKey: 'claim:2b2b2b2b',
      status: 'open',
      resolvedAt: null,
    });
    expect(recorded.value.details).toEqual({ velocity: 5, newDevice: true });
  });

  it('is idempotent per source and dedupe key, but not across sources', async () => {
    const f = await factory();
    const first = await f.sink.record(claimSignal(f.organizationId));
    const retry = await f.sink.record(claimSignal(f.organizationId, { score: 99 }));
    expect(first.ok && retry.ok && retry.value.id === first.value.id).toBe(true);
    expect(retry.ok && retry.value.score).toBe(75);
    const other = await f.sink.record(claimSignal(f.organizationId, { source: 'engagement' }));
    expect(other.ok && first.ok && other.value.id !== first.value.id).toBe(true);
    const unkeyed = await f.sink.record(claimSignal(f.organizationId, { dedupeKey: null }));
    const again = await f.sink.record(claimSignal(f.organizationId, { dedupeKey: null }));
    expect(unkeyed.ok && again.ok && unkeyed.value.id !== again.value.id).toBe(true);
  });

  it('accepts platform-level signals without an organization', async () => {
    const f = await factory();
    const login = await f.sink.record(
      claimSignal(f.organizationId, {
        organizationId: null,
        kind: 'login',
        subjectType: 'user',
        source: 'identity',
        dedupeKey: null,
      }),
    );
    expect(login.ok && login.value.organizationId).toBeNull();
  });

  it('refuses malformed signals', async () => {
    const f = await factory();
    for (const bad of [{ score: 101 }, { score: -1 }, { subjectType: 'Claim!' }, { source: '' }]) {
      const result = await f.sink.record(claimSignal(f.organizationId, bad));
      expect(result.ok || result.error.code).toBe('VALIDATION_FAILED');
    }
  });
};

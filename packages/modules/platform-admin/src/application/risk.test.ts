import { asId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { createPlatformAdminTestBed } from '../infrastructure/test-bed';

const CLAIM = '2b2b2b2b-0000-4000-8000-000000000001';

function setup() {
  const bed = createPlatformAdminTestBed();
  const shop = bed.kit.business({ slug: 'chai-point' });
  return { bed, shop };
}

describe('RiskSignalSink', () => {
  it('records open signals and deduplicates per source and key', async () => {
    const { bed, shop } = setup();
    const signal = {
      organizationId: shop.id,
      kind: 'claim' as const,
      subjectType: 'claim',
      subjectId: CLAIM,
      customerId: WELL_KNOWN.customer1,
      score: 82,
      details: { velocity: 6 },
      source: 'rewards',
      dedupeKey: `claim:${CLAIM}`,
    };
    const first = await bed.module.ports.riskSignalSink.record(signal);
    const again = await bed.module.ports.riskSignalSink.record({ ...signal, score: 90 });
    expect(first.ok && again.ok && again.value.id === first.value.id).toBe(true);
    expect(again.ok && again.value.score).toBe(82);
    const other = await bed.module.ports.riskSignalSink.record({ ...signal, source: 'engagement' });
    expect(other.ok && first.ok && other.value.id !== first.value.id).toBe(true);
    const invalid = await bed.module.ports.riskSignalSink.record({ ...signal, score: 120 });
    expect(invalid.ok || invalid.error.code).toBe('VALIDATION_FAILED');
  });

  it('is reachable across a process boundary for the service role only', async () => {
    const { bed, shop } = setup();
    const input = {
      organizationId: shop.id,
      kind: 'referral' as const,
      subjectType: 'referral',
      subjectId: 'ref-1',
      score: 65,
      source: 'engagement',
    };
    const recorded = await bed.module.useCases.recordRiskSignal.execute(input, bed.serviceCtx());
    expect(recorded.ok && recorded.value).toMatchObject({
      kind: 'referral',
      status: 'open',
      customerId: null,
      dedupeKey: null,
    });
    const denied = await bed.module.useCases.recordRiskSignal.execute(input, bed.adminCtx());
    expect(denied.ok || denied.error.code).toBe('FORBIDDEN');
  });
});

describe('risk triage', () => {
  it('lists signals by score with filters', async () => {
    const { bed, shop } = setup();
    const low = bed.kit.riskSignal({ organizationId: shop.id, score: 40 });
    const high = bed.kit.riskSignal({ organizationId: shop.id, score: 95, kind: 'redemption' });
    bed.kit.riskSignal({
      score: 70,
      status: 'resolved',
      resolvedBy: bed.adminId,
      resolvedAt: bed.clock.now(),
    });
    const open = await bed.module.queries.listRiskSignals.execute({}, bed.adminCtx());
    expect(open.ok && open.value.items.map((s) => s.id)).toEqual([high.id, low.id]);
    const filtered = await bed.module.queries.listRiskSignals.execute(
      { minScore: 50, kind: 'redemption', organizationId: shop.id },
      bed.adminCtx(),
    );
    expect(filtered.ok && filtered.value.items.map((s) => s.id)).toEqual([high.id]);
  });

  it('resolves a signal with a note and RiskSignalResolved', async () => {
    const { bed, shop } = setup();
    const signal = bed.kit.riskSignal({ organizationId: shop.id });
    const resolved = await bed.module.useCases.resolveRiskSignal.execute(
      { signalId: signal.id, resolution: 'resolved', note: 'Known customer, two shops' },
      bed.adminCtx(),
    );
    expect(resolved.ok && resolved.value).toMatchObject({
      signal: { status: 'resolved', resolvedBy: bed.adminId },
      entries: [],
    });
    expect(bed.bus.ofName('RiskSignalResolved')[0]?.payload).toMatchObject({
      signalId: signal.id,
      resolution: 'resolved',
    });
    expect(bed.audit.trail.entries.at(-1)).toMatchObject({
      action: 'risk_signal.resolved',
      organizationId: shop.id,
    });
    const again = await bed.module.useCases.resolveRiskSignal.execute(
      { signalId: signal.id, resolution: 'resolved', note: 'Again' },
      bed.adminCtx(),
    );
    expect(again.ok || again.error.code).toBe('ADMIN_RISK_SIGNAL_RESOLVED');
  });

  it('blocks the actor: entries land in the blocklist and anti-fraud lookups see them', async () => {
    const { bed, shop } = setup();
    const signal = bed.kit.riskSignal({ organizationId: shop.id });
    const blocked = await bed.module.useCases.resolveRiskSignal.execute(
      {
        signalId: signal.id,
        resolution: 'blocked',
        note: 'Same device on forty claims',
        block: [
          { kind: 'device', value: ' dev-77 ' },
          { kind: 'phone', value: '098765 43210', expiresAt: '2026-12-31T00:00:00.000Z' },
        ],
      },
      bed.adminCtx(),
    );
    expect(
      blocked.ok && blocked.value.entries.map((e) => [e.kind, e.value, e.riskSignalId]),
    ).toEqual([
      ['device', 'dev-77', signal.id],
      ['phone', '+919876543210', signal.id],
    ]);
    const matches = await bed.module.ports.blocklistLookup.match([
      { kind: 'phone', value: '+91 98765-43210' },
      { kind: 'device', value: 'dev-77' },
      { kind: 'email', value: 'clean@example.com' },
    ]);
    expect(matches.ok && matches.value.map((m) => m.kind)).toEqual(['device', 'phone']);
    const needsEntries = await bed.module.useCases.resolveRiskSignal.execute(
      { signalId: bed.kit.riskSignal().id, resolution: 'blocked', note: 'Fraud' },
      bed.adminCtx(),
    );
    expect(needsEntries.ok || needsEntries.error.code).toBe('VALIDATION_FAILED');
    const badValue = await bed.module.useCases.resolveRiskSignal.execute(
      {
        signalId: bed.kit.riskSignal().id,
        resolution: 'blocked',
        note: 'Fraud',
        block: [{ kind: 'ip', value: '999.1.1.1' }],
      },
      bed.adminCtx(),
    );
    expect(badValue.ok || badValue.error.code).toBe('ADMIN_BLOCKLIST_VALUE_INVALID');
  });
});

describe('blocklist administration', () => {
  it('adds normalised entries, refuses duplicates, lists and removes them', async () => {
    const { bed } = setup();
    const added = await bed.module.useCases.addToBlocklist.execute(
      { kind: 'email', value: ' Fraud@Example.COM ', reason: 'Bulk fake claims' },
      bed.adminCtx(),
    );
    expect(added.ok && added.value).toMatchObject({
      kind: 'email',
      value: 'fraud@example.com',
      active: true,
      addedBy: bed.adminId,
    });
    const dup = await bed.module.useCases.addToBlocklist.execute(
      { kind: 'email', value: 'fraud@example.com', reason: 'Again' },
      bed.adminCtx(),
    );
    expect(dup.ok || dup.error.code).toBe('ADMIN_BLOCKLIST_ENTRY_EXISTS');
    const temporary = await bed.module.useCases.addToBlocklist.execute(
      {
        kind: 'ip',
        value: '2001:0DB8::0001',
        reason: 'Bot traffic',
        expiresAt: '2026-06-01T10:00:00.000Z',
      },
      bed.adminCtx(),
    );
    expect(temporary.ok && temporary.value.value).toBe('2001:db8::1');
    bed.clock.advance(2 * 3_600_000);
    const active = await bed.module.queries.listBlocklist.execute({}, bed.adminCtx());
    expect(active.ok && active.value.items.map((e) => e.kind)).toEqual(['email']);
    const all = await bed.module.queries.listBlocklist.execute(
      { includeExpired: true, query: 'db8' },
      bed.adminCtx(),
    );
    expect(all.ok && all.value.items.map((e) => [e.value, e.active])).toEqual([
      ['2001:db8::1', false],
    ]);
    const removed = await bed.module.useCases.removeFromBlocklist.execute(
      { entryId: added.ok ? added.value.id : '', reason: 'Appeal accepted' },
      bed.adminCtx(),
    );
    expect(removed.ok && removed.value.value).toBe('fraud@example.com');
    expect(bed.audit.trail.entries.map((e) => e.action)).toEqual([
      'blocklist_entry.added',
      'blocklist_entry.added',
      'blocklist_entry.removed',
    ]);
    const gone = await bed.module.useCases.removeFromBlocklist.execute(
      { entryId: added.ok ? added.value.id : '', reason: 'Again' },
      bed.adminCtx(),
    );
    expect(gone.ok || gone.error.code).toBe('ADMIN_BLOCKLIST_ENTRY_NOT_FOUND');
  });

  it('checks values for admins and the service role, never for end users', async () => {
    const { bed } = setup();
    bed.kit.block('user', 'AAAAAAAA-0000-4000-8000-000000000001');
    const input = {
      candidates: [{ kind: 'user' as const, value: 'aaaaaaaa-0000-4000-8000-000000000001' }],
    };
    const admin = await bed.module.queries.checkBlocklist.execute(input, bed.adminCtx());
    expect(admin.ok && admin.value.map((m) => m.value)).toEqual([
      'aaaaaaaa-0000-4000-8000-000000000001',
    ]);
    expect((await bed.module.queries.checkBlocklist.execute(input, bed.serviceCtx())).ok).toBe(
      true,
    );
    const user = await bed.module.queries.checkBlocklist.execute(
      input,
      bed.userCtx(asId<'UserId'>(WELL_KNOWN.ownerA)),
    );
    expect(user.ok || user.error.code).toBe('FORBIDDEN');
  });
});

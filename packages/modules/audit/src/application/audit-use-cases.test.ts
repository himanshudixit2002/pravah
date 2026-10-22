import {
  FixedClock,
  asId,
  createActorContext,
  noopLogger,
  type ActorContext,
} from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseCsv } from '../domain/csv';
import { createInMemoryAudit, type InMemoryAuditModule } from '../infrastructure/module';
import { AUDIT_VIEW_PERMISSION, requireAuditView, toAuditFilter } from './filters';
import { parseInput } from './validation';
import { z } from 'zod';

let audit: InMemoryAuditModule;
let clock: FixedClock;
const CASHIER = asId<'UserId'>('cccccccc-0000-4000-8000-0000000000c1');
let owner: ActorContext;
let cashier: ActorContext;
let admin: ActorContext;
let service: ActorContext;
let anonymous: ActorContext;

beforeEach(() => {
  clock = new FixedClock();
  audit = createInMemoryAudit({ clock });
  const base = { clock, logger: noopLogger, correlationId: 'corr-uc' };
  owner = createActorContext({
    ...base,
    organizationId: WELL_KNOWN.organizationA,
    actorId: WELL_KNOWN.ownerA,
    permissions: [AUDIT_VIEW_PERMISSION, 'invoice.void'],
  });
  cashier = createActorContext({
    ...base,
    organizationId: WELL_KNOWN.organizationA,
    actorId: CASHIER,
    permissions: ['pos.use'],
  });
  admin = createActorContext({ ...base, actorId: WELL_KNOWN.ownerB, isPlatformAdmin: true });
  service = createActorContext({
    ...base,
    organizationId: WELL_KNOWN.organizationA,
    permissions: '*',
  });
  anonymous = createActorContext({ ...base, organizationId: WELL_KNOWN.organizationA });
});

const sample = {
  action: 'invoice.voided',
  subjectType: 'invoice',
  subjectId: 'inv-1',
  before: { status: 'issued' },
  after: { status: 'void' },
};

describe('helpers', () => {
  it('parseInput reports zod issues as VALIDATION_FAILED', () => {
    const result = parseInput(z.object({ a: z.number() }), { a: 'x' });
    expect(!result.ok && result.error.code).toBe('VALIDATION_FAILED');
    expect(!result.ok && result.error.details.issues).toEqual([
      'a: Invalid input: expected number, received string',
    ]);
  });

  it('requireAuditView needs an organization and the permission unless platform admin', () => {
    expect(requireAuditView(owner).ok).toBe(true);
    expect(!requireAuditView(cashier).ok).toBe(true);
    expect(requireAuditView({ ...admin, organizationId: WELL_KNOWN.organizationB }).ok).toBe(true);
    const noOrg = requireAuditView(admin);
    expect(!noOrg.ok && noOrg.error.code).toBe('FORBIDDEN');
    const anon = requireAuditView(anonymous);
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
  });

  it('toAuditFilter validates the date range', () => {
    const bad = toAuditFilter(
      { from: '2026-01-02T00:00:00Z', to: '2026-01-01T00:00:00Z' },
      'organization',
      WELL_KNOWN.organizationA,
    );
    expect(!bad.ok && bad.error.code).toBe('AUDIT_INVALID_DATE_RANGE');
    const good = toAuditFilter(
      { from: '2026-01-01T00:00:00Z', actorId: WELL_KNOWN.ownerA },
      'all',
      null,
    );
    expect(good.ok && good.value.from?.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(good.ok && good.value.actorId).toBe(WELL_KNOWN.ownerA);
  });
});

describe('RecordAuditEntryUseCase', () => {
  it('records for the signed-in actor and validates the contract', async () => {
    const result = await audit.recordAuditEntry.execute(sample, owner);
    expect(result.ok && result.value.actorId).toBe(WELL_KNOWN.ownerA);
    expect(result.ok && result.value.diff).toEqual({ status: { before: 'issued', after: 'void' } });
    const invalid = await audit.recordAuditEntry.execute({ ...sample, action: 'Nope' }, owner);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const anon = await audit.recordAuditEntry.execute(sample, anonymous);
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
    // Recording needs no special permission: a cashier's actions are logged too.
    const byCashier = await audit.recordAuditEntry.execute(sample, cashier);
    expect(byCashier.ok).toBe(true);
  });
});

describe('ListAuditEntriesQuery / GetAuditEntryQuery', () => {
  it('lists the organization log for viewers only', async () => {
    await audit.recordAuditEntry.execute(sample, owner);
    clock.advance(1000);
    await audit.recordAuditEntry.execute(
      { ...sample, action: 'product.updated', subjectType: 'product' },
      cashier,
    );
    const page = await audit.listAuditEntries.execute({ limit: 1 }, owner);
    expect(page.ok && page.value.items.map((e) => e.action)).toEqual(['product.updated']);
    expect(page.ok && page.value.nextCursor).not.toBeNull();
    const next = await audit.listAuditEntries.execute(
      { limit: 1, cursor: page.ok ? (page.value.nextCursor ?? undefined) : undefined },
      owner,
    );
    expect(next.ok && next.value.items.map((e) => e.action)).toEqual(['invoice.voided']);
    const filtered = await audit.listAuditEntries.execute({ actorId: CASHIER }, owner);
    expect(filtered.ok && filtered.value.items.length).toBe(1);
    const forbidden = await audit.listAuditEntries.execute({}, cashier);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const invalid = await audit.listAuditEntries.execute({ limit: 0 }, owner);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const badRange = await audit.listAuditEntries.execute(
      { from: '2026-01-02T00:00:00Z', to: '2026-01-01T00:00:00Z' },
      owner,
    );
    expect(!badRange.ok && badRange.error.code).toBe('AUDIT_INVALID_DATE_RANGE');
    const asAdminInOrg = await audit.listAuditEntries.execute(
      {},
      { ...admin, organizationId: WELL_KNOWN.organizationA },
    );
    expect(asAdminInOrg.ok && asAdminInOrg.value.items.length).toBe(2);
  });

  it('gets one entry within the caller scope', async () => {
    const recorded = await audit.recordAuditEntry.execute(sample, owner);
    const id = recorded.ok ? recorded.value.id : '';
    const own = await audit.getAuditEntry.execute({ entryId: id }, owner);
    expect(own.ok && own.value.id).toBe(id);
    const other = await audit.getAuditEntry.execute(
      { entryId: id },
      { ...owner, organizationId: WELL_KNOWN.organizationB },
    );
    expect(!other.ok && other.error.code).toBe('NOT_FOUND');
    const byAdmin = await audit.getAuditEntry.execute({ entryId: id }, admin);
    expect(byAdmin.ok && byAdmin.value.id).toBe(id);
    const forbidden = await audit.getAuditEntry.execute({ entryId: id }, cashier);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const invalid = await audit.getAuditEntry.execute({ entryId: 'x' }, owner);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('ListPlatformAuditQuery', () => {
  it('is admin only and supports platform, all and per-organization scopes', async () => {
    await audit.recordAuditEntry.execute(
      { action: 'platform.plan.changed', subjectType: 'plan', subjectId: 'growth' },
      admin,
    );
    await audit.recordAuditEntry.execute(sample, owner);
    const platform = await audit.listPlatformAudit.execute({}, admin);
    expect(platform.ok && platform.value.items.map((e) => e.action)).toEqual([
      'platform.plan.changed',
    ]);
    const all = await audit.listPlatformAudit.execute({ scope: 'all' }, admin);
    expect(all.ok && all.value.items.length).toBe(2);
    const org = await audit.listPlatformAudit.execute(
      { organizationId: WELL_KNOWN.organizationA },
      admin,
    );
    expect(org.ok && org.value.items.map((e) => e.action)).toEqual(['invoice.voided']);
    const forbidden = await audit.listPlatformAudit.execute({}, owner);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const invalid = await audit.listPlatformAudit.execute({ scope: 'nope' as never }, admin);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const badRange = await audit.listPlatformAudit.execute(
      { from: '2026-01-02T00:00:00Z', to: '2026-01-01T00:00:00Z' },
      admin,
    );
    expect(!badRange.ok && badRange.error.code).toBe('AUDIT_INVALID_DATE_RANGE');
  });
});

describe('ExportAuditCsvUseCase', () => {
  it('exports the filtered log as CSV, neutralises formulas and records the export', async () => {
    await audit.recordAuditEntry.execute({ ...sample, device: '=HYPERLINK("x")' }, owner);
    clock.advance(1000);
    await audit.recordAuditEntry.execute(
      { ...sample, action: 'product.updated', subjectType: 'product', subjectId: 'p, "1"' },
      owner,
    );
    const result = await audit.exportAuditCsv.execute({ actionPrefix: 'invoice.' }, owner);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.rowCount).toBe(1);
    expect(result.value.truncated).toBe(false);
    expect(result.value.fileName).toBe('audit-log-2026-01-01.csv');
    const rows = parseCsv(result.value.csv);
    expect(rows[0]?.[0]).toBe('id');
    expect(rows[0]?.length).toBe(15);
    expect(rows[1]?.[5]).toBe('invoice.voided');
    expect(rows[1]?.[12]).toBe('\'=HYPERLINK("x")');
    expect(JSON.parse(rows[1]?.[10] ?? '')).toEqual({
      status: { before: 'issued', after: 'void' },
    });
    const exported = audit.trail.entries.at(-1);
    expect(exported?.action).toBe('audit.exported');
    expect(exported?.after).toMatchObject({
      rowCount: 1,
      truncated: false,
      filter: { actionPrefix: 'invoice.' },
    });

    const everything = await audit.exportAuditCsv.execute({}, owner);
    expect(everything.ok && everything.value.rowCount).toBe(3);
    expect(everything.ok && parseCsv(everything.value.csv)[1]?.[7]).toBe(WELL_KNOWN.organizationA);
  });

  it('paginates through the store and truncates at maxRows', async () => {
    for (let i = 0; i < 105; i += 1) {
      clock.advance(1000);
      await audit.trail.record({ ...sample, subjectId: `inv-${i}` }, service);
    }
    const full = await audit.exportAuditCsv.execute({}, owner);
    expect(full.ok && full.value.rowCount).toBe(105);
    expect(full.ok && full.value.truncated).toBe(false);
    const capped = await audit.exportAuditCsv.execute({ maxRows: 101 }, owner);
    expect(capped.ok && capped.value.rowCount).toBe(101);
    expect(capped.ok && capped.value.truncated).toBe(true);
    const exact = await audit.exportAuditCsv.execute({ maxRows: 107 }, owner);
    expect(exact.ok && exact.value.rowCount).toBe(107);
    expect(exact.ok && exact.value.truncated).toBe(false);
  });

  it('enforces permissions and input validation', async () => {
    const forbidden = await audit.exportAuditCsv.execute({}, cashier);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const invalid = await audit.exportAuditCsv.execute({ maxRows: 0 }, owner);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const badRange = await audit.exportAuditCsv.execute(
      { from: '2026-01-02T00:00:00Z', to: '2026-01-01T00:00:00Z' },
      owner,
    );
    expect(!badRange.ok && badRange.error.code).toBe('AUDIT_INVALID_DATE_RANGE');
  });
});

describe('PurgeExpiredAuditEntriesUseCase', () => {
  it('runs only in the service context and applies the floors', async () => {
    const old = new Date(clock.now().getTime() - 4000 * 86_400_000);
    await audit.trail.record({ ...sample, action: 'product.updated', occurredAt: old }, service);
    await audit.trail.record({ ...sample, occurredAt: old }, service);
    // The purge is platform-wide, so no signed-in user runs it, platform admins included:
    // `audit_purge_expired` is granted to the service role alone and checks the role inside.
    for (const ctx of [owner, admin, { ...admin, organizationId: WELL_KNOWN.organizationA }]) {
      const forbidden = await audit.purgeExpiredAuditEntries.execute({}, ctx);
      expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    }
    const anon = await audit.purgeExpiredAuditEntries.execute({}, anonymous);
    expect(!anon.ok && anon.error.code).toBe('FORBIDDEN');
    expect(audit.trail.entries.length).toBe(2);

    const tooShort = await audit.purgeExpiredAuditEntries.execute({ defaultDays: 10 }, service);
    expect(!tooShort.ok && tooShort.error.code).toBe('AUDIT_RETENTION_BELOW_MINIMUM');
    const invalid = await audit.purgeExpiredAuditEntries.execute({ defaultDays: -1 }, service);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const purged = await audit.purgeExpiredAuditEntries.execute({}, service);
    expect(purged).toEqual({
      ok: true,
      value: { deleted: 2, policy: { defaultDays: 1095, financialDays: 2555 } },
    });
    const again = await audit.purgeExpiredAuditEntries.execute({ financialDays: 4000 }, service);
    expect(again.ok && again.value.deleted).toBe(0);
  });
});

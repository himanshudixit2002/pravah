import {
  Money,
  SequentialIdGenerator,
  asId,
  createActorContext,
  unwrapOrThrow,
  type ActorContext,
  type ActorContextInput,
} from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness, type TestHarness } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { type CreateCustomerInput, type CustomerDto } from '../contracts';
import { createInMemoryCustomers, type InMemoryCustomers } from '../infrastructure/factories';

const ORG = WELL_KNOWN.organizationA;
const OWNER = WELL_KNOWN.ownerA;

let harness: TestHarness;
let module: InMemoryCustomers;
let ctx: ActorContext;

function context(overrides: Partial<ActorContextInput> = {}): ActorContext {
  return createActorContext({
    organizationId: ORG,
    actorId: OWNER,
    permissions: '*',
    correlationId: 'corr-test',
    clock: harness.clock,
    logger: harness.logger,
    ...overrides,
  });
}

async function create(input: CreateCustomerInput, as: ActorContext = ctx): Promise<CustomerDto> {
  return unwrapOrThrow(await module.useCases.createCustomer.execute(input, as)).customer;
}

beforeEach(() => {
  harness = createTestHarness();
  module = createInMemoryCustomers({
    clock: harness.clock,
    ids: new SequentialIdGenerator(),
    random: harness.random,
    publisher: harness.bus,
  });
  ctx = context();
});

describe('CreateCustomer', () => {
  it('creates a normalised customer and publishes CustomerCreated', async () => {
    const result = await module.useCases.createCustomer.execute(
      {
        displayName: ' Ravi  Kumar ',
        phone: '98765 43210',
        email: 'Ravi@Example.com',
        tags: ['VIP'],
      },
      ctx,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.created).toBe(true);
    expect(result.value.customer).toMatchObject({
      displayName: 'Ravi Kumar',
      phone: '+919876543210',
      email: 'ravi@example.com',
      tags: ['vip'],
      source: 'manual',
      status: 'active',
      linked: false,
      linkedAt: null,
      version: 1,
      consent: { marketing: false, whatsapp: false },
    });
    const events = harness.bus.ofName('CustomerCreated');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({
      organizationId: ORG,
      customerId: result.value.customer.id,
      source: 'manual',
    });
    expect(events[0]?.correlationId).toBe('corr-test');
    expect(events[0]?.actorId).toBe(OWNER);
  });

  it('dedupes by phone or email: fails or returns the existing row', async () => {
    const first = await create({ displayName: 'Ravi', phone: '9876543210' });
    const dup = await module.useCases.createCustomer.execute(
      { displayName: 'R Kumar', phone: '+91 98765 43210' },
      ctx,
    );
    expect(!dup.ok && dup.error.code).toBe('CUSTOMER_DUPLICATE');
    expect(!dup.ok && dup.error.details.existingCustomerId).toBe(first.id);
    const pos = await module.useCases.createCustomer.execute(
      {
        displayName: 'R Kumar',
        phone: '9876543210',
        source: 'pos',
        onDuplicate: 'return_existing',
      },
      ctx,
    );
    expect(pos.ok && pos.value).toEqual({ customer: first, created: false });
    expect(harness.bus.ofName('CustomerCreated')).toHaveLength(1);
  });

  it('validates input and enforces access', async () => {
    const bad = await module.useCases.createCustomer.execute(
      { displayName: 'x', phone: '12' },
      ctx,
    );
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');
    const shape = await module.useCases.createCustomer.execute({ displayName: '   ' }, ctx);
    expect(!shape.ok && shape.error.code).toBe('VALIDATION_FAILED');
    const gstin = await module.useCases.createCustomer.execute(
      { displayName: 'x', gstin: 'bad' },
      ctx,
    );
    expect(!gstin.ok && gstin.error.code).toBe('CUSTOMER_GSTIN_INVALID');
    const viewer = await module.useCases.createCustomer.execute(
      { displayName: 'x' },
      context({ permissions: ['customer.view'] }),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const anonymous = await module.useCases.createCustomer.execute(
      { displayName: 'x' },
      context({ actorId: null }),
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    const noOrg = await module.useCases.createCustomer.execute(
      { displayName: 'x' },
      context({ organizationId: null }),
    );
    expect(!noOrg.ok && noOrg.error.code).toBe('FORBIDDEN');
  });
});

describe('input validation at the use-case boundary', () => {
  it('refuses malformed input from any caller with VALIDATION_FAILED, before storage sees it', async () => {
    const notAnId = 'not-a-uuid';
    const shopper = context({ organizationId: null, permissions: [] });
    const results = [
      await module.useCases.updateCustomer.execute(
        { customerId: notAnId, version: 1, displayName: 'x' },
        ctx,
      ),
      await module.useCases.deleteCustomer.execute({ customerId: notAnId, version: 1 }, ctx),
      await module.useCases.addAddress.execute(
        { customerId: notAnId, line1: '1 MG Road', city: 'Pune' },
        ctx,
      ),
      await module.useCases.tagCustomer.execute({ customerId: notAnId, add: ['vip'] }, ctx),
      await module.useCases.addNote.execute({ customerId: notAnId, note: 'called' }, ctx),
      await module.useCases.mergeCustomers.execute({ survivorId: notAnId, loserIds: [] }, ctx),
      await module.useCases.findDuplicates.execute({ limit: 0 }, ctx),
      await module.useCases.importCustomers.execute({ csv: '', mode: 'preview' }, ctx),
      await module.useCases.exportCustomers.execute({ search: 'x'.repeat(101) }, ctx),
      await module.queries.getCustomer360.execute({ customerId: notAnId }, ctx),
      await module.queries.listCustomers.execute({ limit: 1000 }, ctx),
      await module.useCases.startLinkVerification.execute({ contact: 'ab' }, shopper),
      await module.useCases.linkByInvoiceQr.execute({ customerId: notAnId }, shopper),
    ];
    expect(results.map((r) => !r.ok && r.error.code)).toEqual(
      results.map(() => 'VALIDATION_FAILED'),
    );
    expect(module.fakes.sender.sent).toEqual([]);
  });
});

describe('UpdateCustomer / DeleteCustomer', () => {
  it('edits with optimistic concurrency', async () => {
    const ravi = await create({ displayName: 'Ravi', phone: '9876543210' });
    const updated = await module.useCases.updateCustomer.execute(
      {
        customerId: ravi.id,
        version: 1,
        displayName: 'Ravi Kumar',
        birthday: '1990-05-14',
        consent: { whatsapp: true },
      },
      ctx,
    );
    expect(updated.ok && updated.value).toMatchObject({
      displayName: 'Ravi Kumar',
      phone: '+919876543210',
      birthday: '1990-05-14',
      consent: { marketing: false, whatsapp: true },
      version: 2,
    });
    const stale = await module.useCases.updateCustomer.execute(
      { customerId: ravi.id, version: 1, notes: 'late' },
      ctx,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const invalid = await module.useCases.updateCustomer.execute(
      { customerId: ravi.id, version: 2, email: 'nope' },
      ctx,
    );
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const missing = await module.useCases.updateCustomer.execute(
      { customerId: WELL_KNOWN.customer1, version: 1, notes: 'x' },
      ctx,
    );
    expect(!missing.ok && missing.error.code).toBe('CUSTOMER_NOT_FOUND');
    const other = await module.useCases.updateCustomer.execute(
      { customerId: ravi.id, version: 2, notes: 'x' },
      context({ organizationId: WELL_KNOWN.organizationB }),
    );
    expect(!other.ok && other.error.code).toBe('CUSTOMER_NOT_FOUND');
  });

  it('soft deletes, frees the contact and refuses further edits', async () => {
    const ravi = await create({ displayName: 'Ravi', phone: '9876543210' });
    const deleted = await module.useCases.deleteCustomer.execute(
      { customerId: ravi.id, version: 1 },
      ctx,
    );
    expect(deleted.ok && deleted.value).toMatchObject({ status: 'deleted', version: 2 });
    expect(deleted.ok && deleted.value.deletedAt).not.toBeNull();
    const again = await module.useCases.deleteCustomer.execute(
      { customerId: ravi.id, version: 2 },
      ctx,
    );
    expect(!again.ok && again.error.code).toBe('INVALID_STATE_TRANSITION');
    const edit = await module.useCases.updateCustomer.execute(
      { customerId: ravi.id, version: 2, notes: 'x' },
      ctx,
    );
    expect(!edit.ok && edit.error.code).toBe('CUSTOMER_NOT_ACTIVE');
    const reuse = await create({ displayName: 'Ravi again', phone: '9876543210' });
    expect(reuse.id).not.toBe(ravi.id);
    const list = unwrapOrThrow(await module.queries.listCustomers.execute({}, ctx));
    expect(list.items.map((c) => c.id)).toEqual([reuse.id]);
    const stale = await module.useCases.deleteCustomer.execute(
      { customerId: reuse.id, version: 9 },
      ctx,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });
});

describe('addresses, tags and notes', () => {
  it('adds addresses with validation and a single default', async () => {
    const ravi = await create({ displayName: 'Ravi', phone: '9876543210' });
    const home = await module.useCases.addAddress.execute(
      {
        customerId: ravi.id,
        label: 'Home',
        line1: ' 12, MG Road ',
        city: 'Pune',
        stateCode: '27',
        pincode: '411001',
        isDefault: true,
      },
      ctx,
    );
    expect(home.ok && home.value).toMatchObject({
      label: 'Home',
      line1: '12, MG Road',
      country: 'IN',
      isDefault: true,
    });
    const office = await module.useCases.addAddress.execute(
      { customerId: ravi.id, line1: 'Office', city: 'Pune', isDefault: true },
      ctx,
    );
    expect(office.ok).toBe(true);
    const bad = await module.useCases.addAddress.execute(
      { customerId: ravi.id, line1: 'x', city: 'Pune', pincode: '12' },
      ctx,
    );
    expect(!bad.ok && bad.error.code).toBe('CUSTOMER_ADDRESS_INVALID');
    const view = unwrapOrThrow(
      await module.queries.getCustomer360.execute({ customerId: ravi.id }, ctx),
    );
    expect(view.addresses.map((a) => [a.line1, a.isDefault])).toEqual([
      ['12, MG Road', false],
      ['Office', true],
    ]);
  });

  it('tags and notes a customer', async () => {
    const ravi = await create({ displayName: 'Ravi', phone: '9876543210', tags: ['new'] });
    const tagged = await module.useCases.tagCustomer.execute(
      { customerId: ravi.id, add: ['VIP', 'Wholesale'], remove: ['new'] },
      ctx,
    );
    expect(tagged.ok && tagged.value.tags).toEqual(['vip', 'wholesale']);
    const noted = await module.useCases.addNote.execute(
      { customerId: ravi.id, note: 'Prefers evening delivery' },
      ctx,
    );
    expect(noted.ok && noted.value.notes).toBe('[2026-04-01] Prefers evening delivery');
    expect(noted.ok && noted.value.version).toBe(3);
    const viewer = context({ permissions: ['customer.view'] });
    const denied = await module.useCases.addNote.execute(
      { customerId: ravi.id, note: 'x' },
      viewer,
    );
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
  });
});

describe('segments, Customer 360 and lists', () => {
  it('creates, previews, updates and lists segments', async () => {
    const ravi = await create({ displayName: 'Ravi', phone: '9876543210', tags: ['vip'] });
    await create({ displayName: 'Meera', phone: '9876543211' });
    const created = await module.useCases.createSegment.execute(
      {
        name: 'VIP customers',
        conditions: { all: [{ fact: 'tags', op: 'contains', value: 'VIP' }] },
      },
      ctx,
    );
    expect(created.ok && created.value).toMatchObject({
      key: 'vip-customers',
      name: 'VIP customers',
      version: 1,
    });
    expect(created.ok && created.value.conditions).toEqual({
      all: [{ fact: 'tags', op: 'contains', value: 'vip' }],
    });
    const invalid = await module.useCases.createSegment.execute(
      { name: 'Bad', conditions: { all: [{ fact: 'nope', op: '=', value: 1 }] } },
      ctx,
    );
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const dup = await module.useCases.createSegment.execute(
      { name: 'vip customers', conditions: { all: [] } },
      ctx,
    );
    expect(!dup.ok && dup.error.code).toBe('SEGMENT_DUPLICATE');
    const preview = await module.useCases.previewSegment.execute(
      { conditions: { any: [{ fact: 'tags', op: 'contains', value: 'vip' }] }, sampleSize: 5 },
      ctx,
    );
    expect(preview.ok && preview.value.count).toBe(1);
    expect(preview.ok && preview.value.sample.map((c) => c.id)).toEqual([ravi.id]);
    const segmentId = created.ok ? created.value.id : '';
    const updated = await module.useCases.updateSegment.execute(
      { segmentId, version: 1, name: 'VIPs' },
      ctx,
    );
    expect(updated.ok && updated.value).toMatchObject({
      name: 'VIPs',
      key: 'vip-customers',
      version: 2,
    });
    const stale = await module.useCases.updateSegment.execute(
      { segmentId, version: 1, name: 'Late' },
      ctx,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const missing = await module.useCases.updateSegment.execute(
      { segmentId: WELL_KNOWN.customer1, version: 1, name: 'x' },
      ctx,
    );
    expect(!missing.ok && missing.error.code).toBe('SEGMENT_NOT_FOUND');
    const listed = unwrapOrThrow(await module.queries.listSegments.execute({}, ctx));
    expect(listed.map((s) => s.name)).toEqual(['VIPs']);
    const viewer = context({ permissions: ['customer.view'] });
    expect(unwrapOrThrow(await module.queries.listSegments.execute({}, viewer))).toHaveLength(1);
    const denied = await module.useCases.createSegment.execute(
      { name: 'x', conditions: { all: [] } },
      viewer,
    );
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
  });

  it('returns Customer 360 with stats and matching segments, and paged lists', async () => {
    const ravi = await create({ displayName: 'Ravi', phone: '9876543210', tags: ['vip'] });
    harness.clock.advance(1000);
    const meera = await create({ displayName: 'Meera', email: 'meera@example.com' });
    unwrapOrThrow(
      await module.fakes.stats.recordInvoiceIssued({
        organizationId: ORG,
        customerId: asId<'CustomerId'>(ravi.id),
        invoiceId: asId<'InvoiceId'>('10000000-0000-4000-8000-000000000001'),
        grandTotal: Money.of(250_000, 'INR'),
        issuedAt: harness.clock.now(),
      }),
    );
    unwrapOrThrow(
      await module.useCases.createSegment.execute(
        {
          name: 'Spenders',
          conditions: { all: [{ fact: 'lifetime_spend', op: '>=', value: 100000 }] },
        },
        ctx,
      ),
    );
    unwrapOrThrow(
      await module.useCases.createSegment.execute({ name: 'Nobody', conditions: { any: [] } }, ctx),
    );
    const view = unwrapOrThrow(
      await module.queries.getCustomer360.execute({ customerId: ravi.id }, ctx),
    );
    expect(view.customer.id).toBe(ravi.id);
    expect(view.stats).toMatchObject({
      visitCount: 1,
      lifetimeSpend: { amount: '250000', currency: 'INR' },
    });
    expect(view.segments.map((s) => s.key)).toEqual(['spenders']);
    const empty = unwrapOrThrow(
      await module.queries.getCustomer360.execute({ customerId: meera.id }, ctx),
    );
    expect(empty.stats).toMatchObject({
      visitCount: 0,
      lifetimeSpend: { amount: '0', currency: 'INR' },
    });
    expect(empty.segments).toEqual([]);
    const page = unwrapOrThrow(await module.queries.listCustomers.execute({ limit: 1 }, ctx));
    expect(page.items.map((c) => c.id)).toEqual([meera.id]);
    expect(page.items[0]?.stats).toBeNull();
    const next = unwrapOrThrow(
      await module.queries.listCustomers.execute({ limit: 1, cursor: page.nextCursor ?? '' }, ctx),
    );
    expect(next.items.map((c) => c.id)).toEqual([ravi.id]);
    expect(next.items[0]?.stats?.visitCount).toBe(1);
    expect(next.nextCursor).toBeNull();
    const search = unwrapOrThrow(
      await module.queries.listCustomers.execute({ search: 'meera@' }, ctx),
    );
    expect(search.items.map((c) => c.id)).toEqual([meera.id]);
    const none = await module.queries.getCustomer360.execute(
      { customerId: WELL_KNOWN.customer1 },
      ctx,
    );
    expect(!none.ok && none.error.code).toBe('CUSTOMER_NOT_FOUND');
  });
});

describe('import and export', () => {
  const csv = [
    'display_name,phone,email,tags,consent_whatsapp',
    'Ravi Kumar,9876543210,,vip;regular,yes',
    'Meera,,meera@example.com,,',
    ',,nobody@example.com,,',
    'Dup,9876543210,,,',
  ].join('\n');

  it('previews then commits an import', async () => {
    const existing = await create({ displayName: 'Ravi', phone: '9876543210' });
    const preview = await module.useCases.importCustomers.execute({ csv, mode: 'preview' }, ctx);
    expect(preview.ok).toBe(true);
    if (!preview.ok || preview.value.mode !== 'preview') return;
    expect(preview.value).toMatchObject({
      totalRows: 4,
      validRows: 2,
      invalidRows: 2,
      toCreate: 1,
      toUpdate: 1,
    });
    expect(preview.value.rows.map((r) => [r.rowNumber, r.action, r.matchedCustomerId])).toEqual([
      [2, 'update', existing.id],
      [3, 'create', null],
      [4, 'invalid', null],
      [5, 'invalid', null],
    ]);
    expect(preview.value.rows[3]?.errors[0]).toMatch(/duplicate in file/);
    harness.bus.clear();
    const commit = await module.useCases.importCustomers.execute({ csv, mode: 'commit' }, ctx);
    expect(commit.ok).toBe(true);
    if (!commit.ok || commit.value.mode !== 'commit') return;
    expect(commit.value).toMatchObject({ created: 1, updated: 1, failed: 2 });
    expect(commit.value.rows.map((r) => [r.rowNumber, r.action])).toEqual([
      [2, 'updated'],
      [3, 'created'],
      [4, 'failed'],
      [5, 'failed'],
    ]);
    const ravi = unwrapOrThrow(
      await module.queries.getCustomer360.execute({ customerId: existing.id }, ctx),
    );
    expect(ravi.customer).toMatchObject({
      displayName: 'Ravi Kumar',
      tags: ['regular', 'vip'],
      consent: { marketing: false, whatsapp: true },
      version: 2,
    });
    expect(harness.bus.ofName('CustomerCreated').map((e) => e.payload.source)).toEqual(['import']);
  });

  it('rejects malformed files', async () => {
    const broken = await module.useCases.importCustomers.execute(
      { csv: 'display_name,phone\n"unterminated,1', mode: 'preview' },
      ctx,
    );
    expect(!broken.ok && broken.error.code).toBe('CSV_INVALID');
    const noContact = await module.useCases.importCustomers.execute(
      { csv: 'display_name\nRavi', mode: 'preview' },
      ctx,
    );
    expect(!noContact.ok && noContact.error.code).toBe('CUSTOMER_IMPORT_INVALID');
    const small = createInMemoryCustomers({ clock: harness.clock, config: { importMaxRows: 1 } });
    const tooLarge = await small.useCases.importCustomers.execute({ csv, mode: 'preview' }, ctx);
    expect(!tooLarge.ok && tooLarge.error.code).toBe('CUSTOMER_IMPORT_TOO_LARGE');
  });

  it('exports a CSV with stats, only with customer.export', async () => {
    const ravi = await create({ displayName: 'Ravi, Jr.', phone: '9876543210' });
    await create({ displayName: 'Meera', email: 'meera@example.com', isB2b: true });
    unwrapOrThrow(
      await module.fakes.stats.recordInvoiceIssued({
        organizationId: ORG,
        customerId: asId<'CustomerId'>(ravi.id),
        invoiceId: asId<'InvoiceId'>('10000000-0000-4000-8000-000000000001'),
        grandTotal: Money.of(123_450, 'INR'),
        issuedAt: harness.clock.now(),
      }),
    );
    const denied = await module.useCases.exportCustomers.execute(
      {},
      context({ permissions: ['customer.view', 'customer.manage'] }),
    );
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    const exported = unwrapOrThrow(await module.useCases.exportCustomers.execute({}, ctx));
    const lines = exported.csv.trimEnd().split('\r\n');
    expect(lines[0]).toMatch(/^display_name,phone,email/);
    expect(exported.count).toBe(2);
    expect(lines).toHaveLength(3);
    expect(lines.find((l) => l.startsWith('"Ravi, Jr."'))).toContain('1234.50');
    const filtered = unwrapOrThrow(
      await module.useCases.exportCustomers.execute({ isB2b: true }, ctx),
    );
    expect(filtered.count).toBe(1);
    const tiny = createInMemoryCustomers({ clock: harness.clock, config: { exportMaxRows: 1 } });
    unwrapOrThrow(
      await tiny.useCases.createCustomer.execute({ displayName: 'A', phone: '9876543210' }, ctx),
    );
    unwrapOrThrow(
      await tiny.useCases.createCustomer.execute({ displayName: 'B', phone: '9876543211' }, ctx),
    );
    const tooMany = await tiny.useCases.exportCustomers.execute({}, ctx);
    expect(!tooMany.ok && tooMany.error.code).toBe('CUSTOMER_EXPORT_TOO_LARGE');
  });

  it('exports formula-like text so spreadsheets show it as text, and imports it back unchanged', async () => {
    const formula = await create({ displayName: '=1+2', phone: '9876543210', tags: ['-vip'] });
    const exported = unwrapOrThrow(await module.useCases.exportCustomers.execute({}, ctx));
    const line = exported.csv.trimEnd().split('\r\n')[1] ?? '';
    expect(line.startsWith("'=1+2,+919876543210,")).toBe(true);
    expect(line).toContain(",'-vip,");
    const preview = unwrapOrThrow(
      await module.useCases.importCustomers.execute({ csv: exported.csv, mode: 'preview' }, ctx),
    );
    expect(preview.mode === 'preview' && preview.rows[0]).toMatchObject({
      action: 'update',
      displayName: '=1+2',
      matchedCustomerId: formula.id,
    });
  });
});

describe('duplicates and merge', () => {
  it('finds similar names and merges them', async () => {
    const survivor = await create({
      displayName: 'Ravi Kumar',
      phone: '9876543210',
      tags: ['vip'],
    });
    harness.clock.advance(1000);
    const loser = await create({
      displayName: 'Ravi Kumarr',
      email: 'ravi@example.com',
      notes: 'old notes',
    });
    await create({ displayName: 'Meera Iyer', phone: '9876543299' });
    const groups = unwrapOrThrow(await module.useCases.findDuplicates.execute({}, ctx));
    expect(groups).toHaveLength(1);
    expect(groups[0]?.customers.map((c) => c.id).sort()).toEqual([survivor.id, loser.id].sort());
    harness.bus.clear();
    const merged = await module.useCases.mergeCustomers.execute(
      { survivorId: survivor.id, loserIds: [loser.id] },
      ctx,
    );
    expect(merged.ok && merged.value).toMatchObject({
      id: survivor.id,
      phone: '+919876543210',
      email: 'ravi@example.com',
      notes: 'old notes',
      tags: ['vip'],
      version: 2,
    });
    expect(harness.bus.ofName('CustomerMerged').map((e) => e.payload)).toEqual([
      { organizationId: ORG, survivorCustomerId: survivor.id, mergedCustomerIds: [loser.id] },
    ]);
    const gone = unwrapOrThrow(
      await module.queries.getCustomer360.execute({ customerId: loser.id }, ctx),
    );
    expect(gone.customer).toMatchObject({ status: 'merged', mergedIntoId: survivor.id });
    expect(unwrapOrThrow(await module.useCases.findDuplicates.execute({}, ctx))).toEqual([]);
    const again = await module.useCases.mergeCustomers.execute(
      { survivorId: survivor.id, loserIds: [loser.id] },
      ctx,
    );
    expect(!again.ok && again.error.code).toBe('CUSTOMER_MERGE_INVALID');
    const self = await module.useCases.mergeCustomers.execute(
      { survivorId: survivor.id, loserIds: [survivor.id] },
      ctx,
    );
    expect(!self.ok && self.error.code).toBe('CUSTOMER_MERGE_INVALID');
    const missing = await module.useCases.mergeCustomers.execute(
      { survivorId: survivor.id, loserIds: [WELL_KNOWN.customer1] },
      ctx,
    );
    expect(!missing.ok && missing.error.code).toBe('CUSTOMER_NOT_FOUND');
    const noSurvivor = await module.useCases.mergeCustomers.execute(
      { survivorId: WELL_KNOWN.customer1, loserIds: [survivor.id] },
      ctx,
    );
    expect(!noSurvivor.ok && noSurvivor.error.code).toBe('CUSTOMER_NOT_FOUND');
  });
});

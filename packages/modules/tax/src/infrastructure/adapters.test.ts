import { FixedClock, Money, Quantity, asId, noopLogger } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { TaxErrors } from '../domain/errors';
import { invoiceIssuedPayload } from '../domain/fixtures';
import { ledgerEntryFromInvoiceIssued } from '../domain/ledger-from-events';
import { hsnMasterEntries, rateScheduleSeed } from '../domain/hsn-master-data';
import { IndianGstCalculator } from '../domain/indian-gst-calculator';
import { type LedgerReversal } from '../domain/ledger-reversal';
import { NoTaxCalculator } from '../domain/no-tax-calculator';
import { compareRateEntries } from '../domain/rate-schedule';
import { TaxPeriod } from '../domain/tax-period';
import {
  gstLedgerRepositoryContract,
  hsnRepositoryContract,
  rateScheduleRepositoryContract,
  taxCalculatorContract,
} from './__contracts__';
import {
  createDefaultTaxRegimeRegistry,
  createSeededFakeSupabase,
  createSupabaseTax,
} from './factories';
import { InMemoryGstLedgerRepository } from './in-memory/gst-ledger-repository';
import { InMemoryCounterpartyGstinLookup } from './in-memory/gstin-lookup';
import { InMemoryHsnRepository } from './in-memory/hsn-repository';
import { InMemoryRateScheduleRepository } from './in-memory/rate-schedule-repository';
import { TABLES, asSupabaseLike, type SupabaseLike } from './supabase/client';
import { mapSupabaseError } from './supabase/errors';
import { FakeSupabase } from './supabase/fake-supabase';
import { SupabaseGstLedgerRepository } from './supabase/gst-ledger-repository';
import { SupabaseCounterpartyGstinLookup } from './supabase/gstin-lookup';
import { SupabaseHsnRepository } from './supabase/hsn-repository';
import { SupabaseRateScheduleRepository } from './supabase/rate-schedule-repository';
import { LedgerRowSchema, parseRow, toLedgerEntry, toLedgerJson } from './supabase/rows';

const clock = new FixedClock('2026-04-10T09:00:00.000Z');
const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

/** The first item, or a failed test: narrows without a non-null assertion. */
function first<T>(items: readonly T[]): T {
  const [item] = items;
  if (item === undefined) throw new Error('expected at least one item');
  return item;
}

describeContract(
  'TaxCalculator',
  () => new IndianGstCalculator(),
  taxCalculatorContract,
  'IndianGstCalculator',
);
describeContract(
  'TaxCalculator',
  () => new NoTaxCalculator(),
  taxCalculatorContract,
  'NoTaxCalculator',
);
describeContract(
  'TaxCalculator',
  () => {
    const r = createDefaultTaxRegimeRegistry().forCountry('IN');
    if (!r.ok) throw new Error('IN not registered');
    return r.value;
  },
  taxCalculatorContract,
  'registry IN',
);

describeContract(
  'HsnRepository',
  () => new InMemoryHsnRepository(),
  hsnRepositoryContract,
  'in-memory',
);
describeContract(
  'HsnRepository',
  () => new SupabaseHsnRepository(createSeededFakeSupabase()),
  hsnRepositoryContract,
  'supabase over FakeSupabase',
);

describeContract(
  'RateScheduleRepository',
  () => new InMemoryRateScheduleRepository({ clock }),
  rateScheduleRepositoryContract,
  'in-memory',
);
describeContract(
  'RateScheduleRepository',
  () => {
    const db = createSeededFakeSupabase();
    db.setPlatformAdmin(true);
    return new SupabaseRateScheduleRepository(db, { clock });
  },
  rateScheduleRepositoryContract,
  'supabase over FakeSupabase',
);

describeContract(
  'GstLedgerRepository',
  () => new InMemoryGstLedgerRepository(),
  gstLedgerRepositoryContract,
  'in-memory',
);
describeContract(
  'GstLedgerRepository',
  () => new SupabaseGstLedgerRepository(new FakeSupabase()),
  gstLedgerRepositoryContract,
  'supabase over FakeSupabase',
);

describe('counterparty GSTIN lookups', () => {
  it('in-memory seeds expose their rows', () => {
    expect(new InMemoryRateScheduleRepository().all().length).toBe(rateScheduleSeed().length);
    expect(new InMemoryHsnRepository().all().length).toBe(hsnMasterEntries().length);
  });

  it('in-memory registers and clears GSTINs per organization', async () => {
    const lookup = new InMemoryCounterpartyGstinLookup();
    lookup.setCustomerGstin(ORG, 'c1', '27AAPFU0939F1ZV');
    lookup.setVendorGstin(ORG, 'v1', '29AAPFU0939F1ZV');
    expect(await lookup.customerGstin(ORG, 'c1')).toEqual({ ok: true, value: '27AAPFU0939F1ZV' });
    expect(await lookup.vendorGstin(ORG, 'v1')).toEqual({ ok: true, value: '29AAPFU0939F1ZV' });
    expect(await lookup.customerGstin(asId('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 'c1')).toEqual({
      ok: true,
      value: null,
    });
    lookup.setCustomerGstin(ORG, 'c1', null);
    lookup.setVendorGstin(ORG, 'v1', null);
    expect(await lookup.customerGstin(ORG, 'c1')).toEqual({ ok: true, value: null });
    expect(await lookup.vendorGstin(ORG, 'v1')).toEqual({ ok: true, value: null });
  });

  it('supabase answers null until the customers and vendors tables exist', async () => {
    const db = new FakeSupabase();
    const lookup = new SupabaseCounterpartyGstinLookup(db);
    expect(await lookup.customerGstin(ORG, 'c1')).toEqual({ ok: true, value: null });
    db.seed('customers', [{ id: 'c1', organization_id: ORG, gstin: '27AAPFU0939F1ZV' }]);
    db.seed('vendors', [{ id: 'v1', organization_id: ORG, gstin: null }]);
    expect(await lookup.customerGstin(ORG, 'c1')).toEqual({ ok: true, value: '27AAPFU0939F1ZV' });
    expect(await lookup.customerGstin(asId('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 'c1')).toEqual({
      ok: true,
      value: null,
    });
    expect(await lookup.vendorGstin(ORG, 'v1')).toEqual({ ok: true, value: null });
  });
});

describe('Supabase adapters: errors and row mapping', () => {
  it('maps SQL codes, RLS denials and exclusion violations onto domain errors', () => {
    expect(mapSupabaseError({ message: 'FORBIDDEN: platform admin only' }).code).toBe('FORBIDDEN');
    expect(mapSupabaseError({ message: 'UNAUTHENTICATED: sign in' }).code).toBe('UNAUTHENTICATED');
    expect(mapSupabaseError({ message: 'NOT_FOUND' }).code).toBe('NOT_FOUND');
    expect(mapSupabaseError({ message: 'VALIDATION_FAILED: kind' }).code).toBe('VALIDATION_FAILED');
    expect(mapSupabaseError({ message: 'CONFLICT: version' }).code).toBe('CONFLICT');
    expect(mapSupabaseError({ message: 'FORBIDDEN: x' }).details).toMatchObject({ reason: 'x' });
    expect(mapSupabaseError({ message: 'TAX_RATE_OVERLAP: 0902' }).code).toBe(
      TaxErrors.RateOverlap.code,
    );
    expect(mapSupabaseError({ message: 'TAX_INVALID_HSN' }).code).toBe(TaxErrors.InvalidHsn.code);
    expect(mapSupabaseError({ message: 'permission denied', code: '42501' }).code).toBe(
      'FORBIDDEN',
    );
    expect(mapSupabaseError({ message: 'conflicting key', code: '23P01' }).code).toBe(
      TaxErrors.RateOverlap.code,
    );
    const unexpected = mapSupabaseError({ message: 'boom', code: 'XX000', details: 'd' });
    expect(unexpected.code).toBe('UNEXPECTED');
    expect(unexpected.details).toMatchObject({ pgCode: 'XX000', pgDetails: 'd' });
    expect(mapSupabaseError({ message: 'UNKNOWN_CODE: x' }).code).toBe('UNEXPECTED');
  });

  it('surfaces rpc and query errors through the adapters', async () => {
    const db = createSeededFakeSupabase();
    const [seeded] = rateScheduleSeed();
    expect(seeded).toBeDefined();
    if (seeded === undefined) return;
    const rates = new SupabaseRateScheduleRepository(db, { clock });
    const denied = await rates.upsert(seeded, { closePrevious: false });
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    const deniedBatch = await rates.upsertMany([seeded], { closePrevious: false });
    expect(!deniedBatch.ok && deniedBatch.error.code).toBe('FORBIDDEN');
    const hsn = new SupabaseHsnRepository(db);
    const invalid = await hsn.findByCode('nope');
    expect(!invalid.ok && invalid.error.code).toBe(TaxErrors.InvalidHsn.code);
    expect(await hsn.suggest('   ', 5)).toEqual({ ok: true, value: [] });
    db.setLedgerReadable(false);
    const ledger = new SupabaseGstLedgerRepository(db);
    const read = await ledger.listByPeriod(ORG, TaxPeriod.unsafe('2026-04'));
    expect(!read.ok && read.error.code).toBe('FORBIDDEN');
    const ref = {
      documentType: 'invoice' as const,
      documentId: '11111111-1111-4111-8111-111111111111',
    };
    const one = await ledger.findByDocument(ORG, ref);
    expect(!one.ok && one.error.code).toBe('FORBIDDEN');
    const unknownFn = await db.rpc('nope');
    expect(unknownFn.error?.message).toContain('unknown function');
    // A failing or garbled function answer never reads as success.
    const reversal: LedgerReversal = {
      reversedBy: '77777777-7777-4777-8777-777777777779',
      occurredAt: clock.now(),
      period: TaxPeriod.unsafe('2026-04'),
    };
    const failing: SupabaseLike = {
      from: (table) => db.from(table),
      rpc: () => Promise.resolve({ data: null, error: { message: 'CONFLICT: busy' } }),
    };
    const garbled: SupabaseLike = {
      from: (table) => db.from(table),
      rpc: () => Promise.resolve({ data: 'yes', error: null }),
    };
    const down = await new SupabaseGstLedgerRepository(failing).reverse(ORG, ref, reversal);
    expect(!down.ok && down.error.code).toBe('CONFLICT');
    const odd = await new SupabaseGstLedgerRepository(garbled).reverse(ORG, ref, reversal);
    expect(!odd.ok && odd.error.code).toBe('UNEXPECTED');
    const batchDown = await new SupabaseRateScheduleRepository(failing, { clock }).upsertMany(
      [seeded],
      { closePrevious: true },
    );
    expect(!batchDown.ok && batchDown.error.code).toBe('CONFLICT');
  });

  it('reads the whole schedule however low the server row cap', async () => {
    const capped = new FakeSupabase({ rates: rateScheduleSeed(), maxRows: 40 });
    const listed = await new SupabaseRateScheduleRepository(capped, { clock }).list({
      includeExpired: true,
    });
    expect(listed.ok && listed.value).toEqual([...rateScheduleSeed()].sort(compareRateEntries));
    expect(listed.ok && listed.value.length).toBeGreaterThan(capped.maxRows * 4);
  });

  it('rejects rows that fail validation instead of trusting them', async () => {
    const db = new FakeSupabase();
    db.seed('hsn_master', [{ code: 123, description: 'bad' }]);
    const hsn = new SupabaseHsnRepository(db);
    const result = await hsn.findByCode('0902');
    expect(result).toEqual({ ok: true, value: null });
    const codes = await hsn.findByCodes(['0902']);
    expect(codes).toEqual({ ok: true, value: [] });
    db.seed('hsn_master', [{ code: '0902', description: 'bad', default_rate_bp: 'x' }]);
    const broken = await hsn.findByCode('0902');
    expect(!broken.ok && broken.error.code).toBe('UNEXPECTED');
    const brokenMany = await hsn.findByCodes(['0902']);
    expect(brokenMany.ok).toBe(false);
    const rates = new SupabaseRateScheduleRepository(db, { clock });
    db.seed('gst_rate_schedule', [{ id: 'not-a-uuid', hsn_sac: '0902' }]);
    expect((await rates.list({})).ok).toBe(false);
    expect((await rates.rateFor('0902', clock.now())).ok).toBe(false);
  });

  it('round-trips a ledger entry through the jsonb shape with bigint-safe strings', () => {
    const entry = ledgerEntryFromInvoiceIssued(invoiceIssuedPayload(), {
      eventId: '77777777-7777-4777-8777-777777777771',
      counterpartyGstin: '27AAPFU0939F1ZV',
    });
    const json = toLedgerJson(entry);
    expect(json.taxable_minor).toBe('100000');
    expect((json.rate_buckets as { rate_bp: string }[])[0]?.rate_bp).toBe('1800');
    const row = parseRow(LedgerRowSchema, json);
    expect(row.ok).toBe(true);
    if (!row.ok) return;
    const back = toLedgerEntry(row.value);
    expect(back.taxable.equals(entry.taxable)).toBe(true);
    expect(back.period.equals(entry.period)).toBe(true);
    expect(back.rateBuckets).toEqual(entry.rateBuckets);
    expect(back.hsnLines[0]?.quantity?.equals(Quantity.of(2))).toBe(true);
    const line = first(row.value.hsn_lines);
    const noQuantity = toLedgerEntry({
      ...row.value,
      hsn_lines: [{ ...line, quantity_scaled: null, unit: null }],
    });
    expect(noQuantity.hsnLines[0]?.quantity).toBeNull();
    const oddUnit = toLedgerEntry({
      ...row.value,
      hsn_lines: [{ ...line, unit: 'crate' }],
    });
    expect(oddUnit.hsnLines[0]?.quantity?.unit).toBe('unit');
    expect(back.total.equals(Money.of(118_000, 'INR'))).toBe(true);
  });

  it('accepts a real supabase-js client: it exposes every call the adapters chain', () => {
    // No request leaves the process: supabase-js sends a query only when it is awaited.
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const like = asSupabaseLike(real);
    const chain = like
      .from(TABLES.ledger)
      .select('id')
      .eq('organization_id', ORG)
      .in('document_type', ['invoice'])
      .gt('id', '00000000-0000-4000-8000-000000000000')
      .lte('period', '2026-04')
      .like('document_number', 'INV%')
      .or('reversed_by.is.null,period.gte.2026-04')
      .order('id', { ascending: true })
      .limit(10);
    expect(typeof chain.then).toBe('function');
    expect(typeof chain.maybeSingle).toBe('function');
    expect(typeof like.rpc('tax_rate_for', { p_hsn_sac: '0902' }).then).toBe('function');
    const module = createSupabaseTax({ client: like, clock });
    expect(module.handlers).toHaveLength(4);
  });

  it('wires the production module over a client', async () => {
    const db = createSeededFakeSupabase();
    const module = createSupabaseTax({ client: db, clock });
    expect(module.regimes.countries()).toEqual(['IN']);
    const rates = await module.queries.listTaxRates.execute(
      { hsnSac: '0902' },
      {
        organizationId: null,
        actorId: null,
        permissions: new Set(),
        branchIds: null,
        isPlatformAdmin: false,
        correlationId: 'c',
        clock,
        logger: noopLogger,
      },
    );
    expect(rates.ok && rates.value.rates[0]?.hsnSac).toBe('0902');
    expect(hsnMasterEntries().length).toBe(db.table('hsn_master').length);
  });
});

import { FixedClock, Money, Quantity, asId, noopLogger } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import { type SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { TaxErrors } from '../domain/errors';
import { invoiceIssuedPayload } from '../domain/fixtures';
import { ledgerEntryFromInvoiceIssued } from '../domain/ledger-from-events';
import { hsnMasterEntries, rateScheduleSeed } from '../domain/hsn-master-data';
import { IndianGstCalculator } from '../domain/indian-gst-calculator';
import { NoTaxCalculator } from '../domain/no-tax-calculator';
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
import { asSupabaseLike } from './supabase/client';
import { mapSupabaseError } from './supabase/errors';
import { FakeSupabase } from './supabase/fake-supabase';
import { SupabaseGstLedgerRepository } from './supabase/gst-ledger-repository';
import { SupabaseCounterpartyGstinLookup } from './supabase/gstin-lookup';
import { SupabaseHsnRepository } from './supabase/hsn-repository';
import { SupabaseRateScheduleRepository } from './supabase/rate-schedule-repository';
import { LedgerRowSchema, parseRow, toLedgerEntry, toLedgerJson } from './supabase/rows';

const clock = new FixedClock('2026-04-10T09:00:00.000Z');
const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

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
    const rates = new SupabaseRateScheduleRepository(db, { clock });
    const denied = await rates.upsert(rateScheduleSeed()[0]!, { closePrevious: false });
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    const hsn = new SupabaseHsnRepository(db);
    const invalid = await hsn.findByCode('nope');
    expect(!invalid.ok && invalid.error.code).toBe(TaxErrors.InvalidHsn.code);
    expect(await hsn.suggest('   ', 5)).toEqual({ ok: true, value: [] });
    db.setLedgerReadable(false);
    const ledger = new SupabaseGstLedgerRepository(db);
    const read = await ledger.listByPeriod(ORG, TaxPeriod.unsafe('2026-04'));
    expect(!read.ok && read.error.code).toBe('FORBIDDEN');
    const one = await ledger.findByDocument(ORG, {
      documentType: 'invoice',
      documentId: '11111111-1111-4111-8111-111111111111',
    });
    expect(!one.ok && one.error.code).toBe('FORBIDDEN');
    const unknownFn = await db.rpc('nope');
    expect(unknownFn.error?.message).toContain('unknown function');
    const bad = await ledger.reverse(ORG, { documentType: 'invoice', documentId: 'x' }, 'y');
    expect(bad.ok && bad.value).toBe(false);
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
    const noQuantity = toLedgerEntry({
      ...row.value,
      hsn_lines: [{ ...row.value.hsn_lines[0]!, quantity_scaled: null, unit: null }],
    });
    expect(noQuantity.hsnLines[0]?.quantity).toBeNull();
    const oddUnit = toLedgerEntry({
      ...row.value,
      hsn_lines: [{ ...row.value.hsn_lines[0]!, unit: 'crate' }],
    });
    expect(oddUnit.hsnLines[0]?.quantity?.unit).toBe('unit');
    expect(back.total.equals(Money.of(118_000, 'INR'))).toBe(true);
  });

  it('bridges a supabase-js client to the narrow adapter surface', () => {
    const fake = createSeededFakeSupabase();
    const bridged = asSupabaseLike(fake as unknown as SupabaseClient);
    expect(bridged).toBe(fake);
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

import {
  CommonErrors,
  SequentialIdGenerator,
  asId,
  createActorContext,
  type ActorContext,
} from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { TaxErrors } from '../domain/errors';
import {
  creditNoteIssuedPayload,
  invoiceIssuedPayload,
  vendorBillRecordedPayload,
} from '../domain/fixtures';
import {
  ledgerEntryFromCreditNoteIssued,
  ledgerEntryFromInvoiceIssued,
  ledgerEntryFromVendorBillRecorded,
} from '../domain/ledger-from-events';
import { NoTaxCalculator } from '../domain/no-tax-calculator';
import { createInMemoryTax, type InMemoryTax } from '../infrastructure/factories';
import { GST_EXPORT_PERMISSION, GST_REPORT_PERMISSIONS, requireAnyPermission } from './support';

const ORG = WELL_KNOWN.organizationA;
const OWNER = WELL_KNOWN.ownerA;
const GSTIN = '27AAPFU0939F1ZV';
const START = '2026-04-10T09:00:00.000Z';

describe('tax use cases', () => {
  let harness = createTestHarness({ now: START });
  let tax: InMemoryTax;
  let ids = new SequentialIdGenerator();

  const ctx = (
    overrides: {
      permissions?: readonly string[] | '*';
      actorId?: null;
      organizationId?: null;
      admin?: boolean;
    } = {},
  ): ActorContext =>
    createActorContext({
      organizationId: overrides.organizationId === null ? null : ORG,
      actorId: overrides.actorId === null ? null : OWNER,
      permissions: overrides.permissions ?? '*',
      isPlatformAdmin: overrides.admin ?? false,
      clock: harness.clock,
      logger: harness.logger,
    });

  beforeEach(() => {
    harness = createTestHarness({ now: START });
    ids = new SequentialIdGenerator();
    tax = createInMemoryTax({ clock: harness.clock, ids, logger: harness.logger });
  });

  describe('CalculateTaxPreview', () => {
    const line = (over: Record<string, unknown> = {}) => ({
      lineId: 'L1',
      taxableAmountOrPrice: { amount: '10000', currency: 'INR' },
      ...over,
    });

    it('computes a document with explicit rates and maps the result to the DTO', async () => {
      const result = await tax.useCases.calculateTaxPreview.execute(
        {
          supplierStateCode: '27',
          placeOfSupplyStateCode: '29',
          lines: [line({ rateBasisPoints: 1800, hsnSac: '0902' })],
        },
        ctx(),
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toMatchObject({
        countryCode: 'IN',
        documentKind: 'tax_invoice',
        isInterState: true,
        taxTotal: { amount: '1800', currency: 'INR' },
        grandTotal: { amount: '11800', currency: 'INR' },
        totalInWords: 'Rupees One Hundred Eighteen Only',
      });
      expect(result.value.lines[0]).toMatchObject({
        hsnSac: '0902',
        quantity: { scaled: '1000', unit: 'pcs' },
        taxes: [
          {
            taxType: 'IGST',
            rateBasisPoints: 1800,
            ratePercent: '18',
            amount: { amount: '1800', currency: 'INR' },
          },
        ],
      });
      expect(result.value.breakup).toEqual([
        {
          taxType: 'IGST',
          rateBasisPoints: 1800,
          ratePercent: '18',
          taxableAmount: { amount: '10000', currency: 'INR' },
          taxAmount: { amount: '1800', currency: 'INR' },
        },
      ]);
    });

    it('fills missing rates from the schedule on the document date, then the master default', async () => {
      const today = await tax.useCases.calculateTaxPreview.execute(
        {
          supplierStateCode: '27',
          placeOfSupplyStateCode: '27',
          lines: [line({ hsnSac: '0405' })],
        },
        ctx(),
      );
      expect(today.ok && today.value.taxTotal.amount).toBe('500');
      const historic = await tax.useCases.calculateTaxPreview.execute(
        {
          supplierStateCode: '27',
          placeOfSupplyStateCode: '27',
          documentDate: '2025-09-01T00:00:00.000Z',
          lines: [line({ hsnSac: '0405' })],
        },
        ctx(),
      );
      expect(historic.ok && historic.value.taxTotal.amount).toBe('1200');
      tax.fakes.hsn.add({
        code: '12345678',
        description: 'Only in the master',
        defaultRateBasisPoints: 2800n,
        defaultCessBasisPoints: 100n,
        isService: false,
        chapter: '12',
      });
      const fromMaster = await tax.useCases.calculateTaxPreview.execute(
        {
          supplierStateCode: '27',
          placeOfSupplyStateCode: '27',
          lines: [line({ hsnSac: '12345678' })],
        },
        ctx(),
      );
      expect(fromMaster.ok && fromMaster.value.taxTotal.amount).toBe('2900');
      const cessFromSchedule = await tax.useCases.calculateTaxPreview.execute(
        {
          supplierStateCode: '27',
          placeOfSupplyStateCode: '27',
          lines: [line({ hsnSac: '21069020' })],
        },
        ctx(),
      );
      expect(
        cessFromSchedule.ok &&
          cessFromSchedule.value.breakup.map((b) => [b.taxType, b.ratePercent]),
      ).toEqual([
        ['CGST', '14'],
        ['SGST', '14'],
        ['CESS', '60'],
      ]);
      const untaxed = await tax.useCases.calculateTaxPreview.execute(
        {
          supplierStateCode: '27',
          placeOfSupplyStateCode: '27',
          lines: [line({ supplyType: 'exempt' })],
        },
        ctx(),
      );
      expect(untaxed.ok && untaxed.value.documentKind).toBe('bill_of_supply');
    });

    it('fails when a rate cannot be resolved and surfaces validation and regime errors', async () => {
      const noRate = await tax.useCases.calculateTaxPreview.execute(
        { supplierStateCode: '27', placeOfSupplyStateCode: '27', lines: [line()] },
        ctx(),
      );
      expect(!noRate.ok && noRate.error.code).toBe(TaxErrors.RateNotFound.code);
      const unknownHsn = await tax.useCases.calculateTaxPreview.execute(
        {
          supplierStateCode: '27',
          placeOfSupplyStateCode: '27',
          lines: [line({ hsnSac: '87654321' })],
        },
        ctx(),
      );
      expect(!unknownHsn.ok && unknownHsn.error.code).toBe(TaxErrors.RateNotFound.code);
      const invalid = await tax.useCases.calculateTaxPreview.execute(
        { supplierStateCode: '2', placeOfSupplyStateCode: '27', lines: [] },
        ctx(),
      );
      expect(!invalid.ok && invalid.error.code).toBe(CommonErrors.ValidationFailed.code);
      const badState = await tax.useCases.calculateTaxPreview.execute(
        {
          supplierStateCode: '99',
          placeOfSupplyStateCode: '27',
          lines: [line({ rateBasisPoints: 500 })],
        },
        ctx(),
      );
      expect(!badState.ok && badState.error.code).toBe(TaxErrors.InvalidStateCode.code);
      const noRegime = await tax.useCases.calculateTaxPreview.execute(
        { countryCode: 'ae', supplierStateCode: '27', placeOfSupplyStateCode: '27', lines: [] },
        ctx(),
      );
      expect(!noRegime.ok && noRegime.error.code).toBe(TaxErrors.RegimeNotRegistered.code);
      const anonymous = await tax.useCases.calculateTaxPreview.execute(
        { supplierStateCode: '27', placeOfSupplyStateCode: '27', lines: [] },
        ctx({ actorId: null }),
      );
      expect(!anonymous.ok && anonymous.error.code).toBe(CommonErrors.Unauthenticated.code);
      // An unknown currency is a bad request, not a crash inside Money.
      const unknownCurrency = await tax.useCases.calculateTaxPreview.execute(
        {
          supplierStateCode: '27',
          placeOfSupplyStateCode: '27',
          lines: [
            line({
              rateBasisPoints: 1800,
              taxableAmountOrPrice: { amount: '10000', currency: 'XYZ' },
            }),
          ],
        },
        ctx(),
      );
      expect(!unknownCurrency.ok && unknownCurrency.error.code).toBe(
        CommonErrors.ValidationFailed.code,
      );
    });

    it('routes other countries to their registered regime', async () => {
      tax.regimes.register('AE', () => new NoTaxCalculator('AE'));
      const result = await tax.useCases.calculateTaxPreview.execute(
        {
          countryCode: 'AE',
          supplierStateCode: '27',
          placeOfSupplyStateCode: '27',
          lines: [line({ rateBasisPoints: 500 })],
        },
        ctx(),
      );
      expect(result.ok && result.value).toMatchObject({
        countryCode: 'AE',
        taxTotal: { amount: '0' },
      });
    });
  });

  describe('GST reports', () => {
    beforeEach(async () => {
      const invoice = ledgerEntryFromInvoiceIssued(invoiceIssuedPayload(), {
        eventId: ids.next(),
        counterpartyGstin: GSTIN,
      });
      await tax.fakes.ledger.upsert(invoice);
      await tax.fakes.ledger.upsert(
        ledgerEntryFromCreditNoteIssued(creditNoteIssuedPayload(), {
          eventId: ids.next(),
          counterpartyGstin: GSTIN,
          original: invoice,
        }),
      );
      await tax.fakes.ledger.upsert(
        ledgerEntryFromVendorBillRecorded(vendorBillRecordedPayload(), {
          eventId: ids.next(),
          counterpartyGstin: null,
        }),
      );
      await tax.fakes.ledger.upsert(
        ledgerEntryFromInvoiceIssued(
          {
            ...invoiceIssuedPayload({ invoiceId: '11111111-1111-4111-8111-111111111199' }),
            organizationId: WELL_KNOWN.organizationB,
          },
          { eventId: ids.next(), counterpartyGstin: null },
        ),
      );
    });

    it('GetGstr1 builds the organization-scoped summary for a period', async () => {
      const result = await tax.queries.getGstr1.execute(
        { period: '2026-04' },
        ctx({ permissions: ['report.view'] }),
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.period).toBe('2026-04');
      expect(result.value.b2b).toEqual([expect.objectContaining({ gstin: GSTIN })]);
      expect(result.value.cdnr[0]?.documents[0]?.documentType).toBe('credit_note');
      expect(result.value.totals).toMatchObject({
        invoices: 1,
        creditNotes: 1,
        taxable: { amount: '90000' },
      });
      expect(result.value.hsn.rows[0]).toMatchObject({ hsnSac: '0902', rateBasisPoints: 1800 });
    });

    it('maps B2CL and B2CS sections and exports as DTOs', async () => {
      await tax.fakes.ledger.upsert(
        ledgerEntryFromInvoiceIssued(
          invoiceIssuedPayload({
            invoiceId: '11111111-1111-4111-8111-111111111121',
            interState: true,
            taxable: 20_000_000n,
            customerId: null,
          }),
          { eventId: ids.next(), counterpartyGstin: null },
        ),
      );
      await tax.fakes.ledger.upsert(
        ledgerEntryFromInvoiceIssued(
          invoiceIssuedPayload({
            invoiceId: '11111111-1111-4111-8111-111111111122',
            taxable: 1_000n,
            customerId: null,
          }),
          { eventId: ids.next(), counterpartyGstin: null },
        ),
      );
      await tax.fakes.ledger.upsert(
        ledgerEntryFromInvoiceIssued(
          invoiceIssuedPayload({
            invoiceId: '11111111-1111-4111-8111-111111111123',
            placeOfSupplyStateCode: '96',
            interState: true,
            customerId: null,
          }),
          { eventId: ids.next(), counterpartyGstin: null },
        ),
      );
      const result = await tax.queries.getGstr1.execute({ period: '2026-04' }, ctx());
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.b2cl).toEqual([
        expect.objectContaining({
          placeOfSupply: '29',
          documents: [
            expect.objectContaining({
              supplyCategory: 'b2cl',
              value: { amount: '23600000', currency: 'INR' },
            }),
          ],
        }),
      ]);
      expect(result.value.b2cs).toEqual([
        expect.objectContaining({
          placeOfSupply: '27',
          supplyType: 'INTRA',
          rateBasisPoints: 1800,
          cgst: { amount: '90', currency: 'INR' },
        }),
      ]);
      expect(result.value.exports[0]).toMatchObject({
        supplyCategory: 'export',
        items: [{ kind: 'taxable', rateBasisPoints: 1800 }],
      });
      expect(result.value.cdnur).toEqual([]);
    });

    it('GetGstr3b and GetHsnSummary answer for accountants and managers alike', async () => {
      const b = await tax.queries.getGstr3b.execute(
        { period: '2026-04' },
        ctx({ permissions: ['ledger.view'] }),
      );
      expect(b.ok && b.value.outward.taxable.taxable.amount).toBe('90000');
      expect(b.ok && b.value.itc.allOther.cgst.amount).toBe('4500');
      expect(b.ok && b.value.payable.cgst).toMatchObject({
        output: { amount: '8100' },
        itc: { amount: '4500' },
        netPayable: { amount: '3600' },
      });
      const h = await tax.queries.getHsnSummary.execute(
        { period: '2026-04' },
        ctx({ permissions: ['report.view', 'pos.use'] }),
      );
      expect(h.ok && h.value.rows.length).toBe(1);
      expect(h.ok && h.value.rows[0]).toMatchObject({
        quantity: { scaled: '2000', unit: 'pcs' },
        uqc: 'PCS',
      });
      const empty = await tax.queries.getHsnSummary.execute({ period: '2030-01' }, ctx());
      expect(empty.ok && empty.value.rows).toEqual([]);
    });

    it('refuses without a report permission, without an organization, and with a bad period', async () => {
      const forbidden = await tax.queries.getGstr1.execute(
        { period: '2026-04' },
        ctx({ permissions: ['pos.use'] }),
      );
      expect(!forbidden.ok && forbidden.error.code).toBe(CommonErrors.Forbidden.code);
      const anonymous = await tax.queries.getGstr3b.execute(
        { period: '2026-04' },
        ctx({ actorId: null }),
      );
      expect(!anonymous.ok && anonymous.error.code).toBe(CommonErrors.Unauthenticated.code);
      const noOrg = await tax.queries.getHsnSummary.execute(
        { period: '2026-04' },
        ctx({ organizationId: null }),
      );
      expect(!noOrg.ok && noOrg.error.code).toBe(CommonErrors.Forbidden.code);
      const badPeriod = await tax.queries.getGstr1.execute({ period: '2026/04' }, ctx());
      expect(!badPeriod.ok && badPeriod.error.code).toBe(CommonErrors.ValidationFailed.code);
      expect(
        requireAnyPermission(ctx({ permissions: ['ledger.view'] }), GST_REPORT_PERMISSIONS).ok,
      ).toBe(true);
    });

    it('ExportGstr1Json needs report.export, read access to the ledger and a valid GSTIN', async () => {
      const result = await tax.useCases.exportGstr1Json.execute(
        { period: '2026-04', gstin: GSTIN.toLowerCase() },
        ctx({ permissions: ['report.view', GST_EXPORT_PERMISSION] }),
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.gstin).toBe(GSTIN);
      expect(result.value.fp).toBe('042026');
      expect(result.value.b2b[0]?.inv[0]).toMatchObject({
        inum: 'INV/2026-27/0001',
        idt: '15-04-2026',
        val: 1180,
      });
      expect(result.value.cdnr[0]?.nt[0]).toMatchObject({ val: 118 });
      const viewerOnly = await tax.useCases.exportGstr1Json.execute(
        { period: '2026-04', gstin: GSTIN },
        ctx({ permissions: ['report.view'] }),
      );
      expect(!viewerOnly.ok && viewerOnly.error.code).toBe(CommonErrors.Forbidden.code);
      // RLS serves the ledger to report.view / ledger.view holders only: an export-only role would
      // get an empty return, so it is refused instead.
      const exportOnly = await tax.useCases.exportGstr1Json.execute(
        { period: '2026-04', gstin: GSTIN },
        ctx({ permissions: [GST_EXPORT_PERMISSION] }),
      );
      expect(!exportOnly.ok && exportOnly.error.code).toBe(CommonErrors.Forbidden.code);
      const accountant = await tax.useCases.exportGstr1Json.execute(
        { period: '2026-04', gstin: GSTIN },
        ctx({ permissions: ['ledger.view', GST_EXPORT_PERMISSION] }),
      );
      expect(accountant.ok && accountant.value.b2b).toHaveLength(1);
      const badGstin = await tax.useCases.exportGstr1Json.execute(
        { period: '2026-04', gstin: '27AAPFU0939F1Z0' },
        ctx(),
      );
      expect(!badGstin.ok && badGstin.error.code).toBe(CommonErrors.ValidationFailed.code);
      const shortGstin = await tax.useCases.exportGstr1Json.execute(
        { period: '2026-04', gstin: 'short' },
        ctx(),
      );
      expect(!shortGstin.ok && shortGstin.error.code).toBe(CommonErrors.ValidationFailed.code);
      const noOrg = await tax.useCases.exportGstr1Json.execute(
        { period: '2026-04', gstin: GSTIN },
        ctx({ organizationId: null }),
      );
      expect(noOrg.ok).toBe(false);
    });
  });

  describe('rates and HSN', () => {
    it('ListTaxRates is public and filters by prefix and date', async () => {
      const anonymous = ctx({ actorId: null, organizationId: null, permissions: [] });
      const all = await tax.queries.listTaxRates.execute({}, anonymous);
      expect(all.ok && all.value.rates.length).toBeGreaterThan(150);
      expect(all.ok && all.value.standardSlabsBasisPoints).toEqual([
        0, 25, 300, 500, 1200, 1800, 2800, 4000,
      ]);
      const butter = await tax.queries.listTaxRates.execute({ hsnSac: '04 05' }, anonymous);
      expect(
        butter.ok && butter.value.rates.map((r) => [r.rateBasisPoints, r.effectiveTo]),
      ).toEqual([[500, null]]);
      const history = await tax.queries.listTaxRates.execute(
        { hsnSac: '0405', includeExpired: true },
        anonymous,
      );
      expect(history.ok && history.value.rates.map((r) => r.rateBasisPoints)).toEqual([1200, 500]);
      const dated = await tax.queries.listTaxRates.execute(
        { hsnSac: '0405', onDate: '2020-01-01T00:00:00.000Z' },
        anonymous,
      );
      expect(dated.ok && dated.value.rates.map((r) => r.rateBasisPoints)).toEqual([1200]);
      const invalid = await tax.queries.listTaxRates.execute({ hsnSac: 'x' }, anonymous);
      expect(!invalid.ok && invalid.error.code).toBe(CommonErrors.ValidationFailed.code);
    });

    it('SuggestHsn ranks matches and respects the limit', async () => {
      const result = await tax.queries.suggestHsn.execute(
        { query: 'tea', limit: 3 },
        ctx({ actorId: null }),
      );
      expect(result.ok && result.value[0]).toMatchObject({
        code: '0902',
        isService: false,
        defaultRateBasisPoints: 500,
      });
      const limited = await tax.queries.suggestHsn.execute(
        { query: 'oil', limit: 3 },
        ctx({ actorId: null }),
      );
      expect(limited.ok && limited.value.length).toBe(3);
      expect(
        limited.ok && limited.value.every((e) => e.description.toLowerCase().includes('oil')),
      ).toBe(true);
      const blank = await tax.queries.suggestHsn.execute({ query: '  ' }, ctx());
      expect(blank).toEqual({ ok: true, value: [] });
      const tooLong = await tax.queries.suggestHsn.execute({ query: 'x'.repeat(101) }, ctx());
      expect(tooLong.ok).toBe(false);
    });

    it('AdminUpdateRateSchedule is platform-admin only and publishes effective-dated changes', async () => {
      const denied = await tax.useCases.adminUpdateRateSchedule.execute(
        { entries: [{ hsnSac: '0902', rateBasisPoints: 1200, effectiveFrom: '2027-01-01' }] },
        ctx(),
      );
      expect(!denied.ok && denied.error.code).toBe(CommonErrors.Forbidden.code);
      const saved = await tax.useCases.adminUpdateRateSchedule.execute(
        {
          entries: [
            {
              hsnSac: '0902',
              rateBasisPoints: 1200,
              effectiveFrom: '2027-01-01',
              description: 'Tea revised',
            },
            {
              id: '99999999-9999-4999-8999-999999999999',
              hsnSac: '99 99 99',
              rateBasisPoints: 1800,
              cessBasisPoints: 0,
              effectiveFrom: '2026-01-01',
            },
          ],
        },
        ctx({ admin: true }),
      );
      expect(saved.ok).toBe(true);
      if (!saved.ok) return;
      expect(saved.value).toHaveLength(2);
      expect(saved.value[0]).toMatchObject({
        id: '00000000-0000-4000-8000-000000000001',
        hsnSac: '0902',
        rateBasisPoints: 1200,
        isService: false,
      });
      expect(saved.value[1]).toMatchObject({
        id: '99999999-9999-4999-8999-999999999999',
        hsnSac: '999999',
        isService: true,
      });
      const current = await tax.fakes.rates.rateFor('0902', new Date('2027-02-01T00:00:00.000Z'));
      expect(current.ok && current.value?.rateBasisPoints).toBe(1200n);
      const closed = await tax.fakes.rates.list({ hsnSac: '0902', includeExpired: true });
      expect(closed.ok && closed.value[0]?.effectiveTo).toBe('2026-12-31');
      const overlap = await tax.useCases.adminUpdateRateSchedule.execute(
        {
          entries: [{ hsnSac: '0902', rateBasisPoints: 500, effectiveFrom: '2027-06-01' }],
          closePrevious: false,
        },
        ctx({ admin: true }),
      );
      expect(!overlap.ok && overlap.error.code).toBe(TaxErrors.RateOverlap.code);
      // A notification lands whole or not at all: the overlap in the second entry keeps the first out.
      const valid = { hsnSac: '12345678', rateBasisPoints: 500, effectiveFrom: '2027-04-01' };
      const before = await tax.fakes.rates.list({ includeExpired: true });
      const halfBad = await tax.useCases.adminUpdateRateSchedule.execute(
        {
          entries: [valid, { hsnSac: '0902', rateBasisPoints: 500, effectiveFrom: '2027-06-01' }],
          closePrevious: false,
        },
        ctx({ admin: true }),
      );
      expect(!halfBad.ok && halfBad.error.code).toBe(TaxErrors.RateOverlap.code);
      expect(await tax.fakes.rates.list({ includeExpired: true })).toEqual(before);
      const alone = await tax.useCases.adminUpdateRateSchedule.execute(
        { entries: [valid], closePrevious: false },
        ctx({ admin: true }),
      );
      expect(alone.ok && alone.value.map((r) => r.hsnSac)).toEqual(['12345678']);
      const invalidDates = await tax.useCases.adminUpdateRateSchedule.execute(
        {
          entries: [
            {
              hsnSac: '0902',
              rateBasisPoints: 500,
              effectiveFrom: '2027-06-01',
              effectiveTo: '2027-01-01',
            },
          ],
        },
        ctx({ admin: true }),
      );
      expect(!invalidDates.ok && invalidDates.error.code).toBe(TaxErrors.InvalidPeriod.code);
      const empty = await tax.useCases.adminUpdateRateSchedule.execute(
        { entries: [] },
        ctx({ admin: true }),
      );
      expect(!empty.ok && empty.error.code).toBe(CommonErrors.ValidationFailed.code);
      const anonymous = await tax.useCases.adminUpdateRateSchedule.execute(
        { entries: [] },
        ctx({ actorId: null }),
      );
      expect(!anonymous.ok && anonymous.error.code).toBe(CommonErrors.Unauthenticated.code);
    });
  });

  it('createInMemoryTax wires defaults and exposes the fakes', () => {
    const bare = createInMemoryTax();
    expect(bare.regimes.countries()).toEqual(['IN']);
    expect(bare.handlers.map((h) => h.event).sort()).toEqual([
      'CreditNoteIssued',
      'InvoiceIssued',
      'InvoiceVoided',
      'VendorBillRecorded',
    ]);
    expect(bare.handlerDeps.ledger).toBe(bare.fakes.ledger);
    expect(asId<'OrganizationId'>(ORG)).toBe(ORG);
  });
});

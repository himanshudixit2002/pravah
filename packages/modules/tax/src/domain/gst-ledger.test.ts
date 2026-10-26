import { Money, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { TaxErrors } from './errors';
import {
  FIXTURE_CUSTOMER,
  creditNoteIssuedPayload,
  inr,
  interBreakup,
  intraBreakup,
  invoiceIssuedPayload,
  vendorBillRecordedPayload,
} from './fixtures';
import {
  B2CL_THRESHOLD_MINOR,
  classifySupply,
  documentRef,
  isBucketKind,
  isDocumentType,
  isReversed,
  isSupplyCategory,
  rateBucketsFromBreakup,
  rateBucketsFromLines,
  reverseEntry,
  sumBuckets,
  zeroRatedAsTaxable,
} from './gst-ledger';
import { LEDGER_CURRENCY, requireLedgerCurrency } from './ledger-currency';
import {
  ledgerEntryFromCreditNoteIssued,
  ledgerEntryFromInvoiceIssued,
  ledgerEntryFromVendorBillRecorded,
} from './ledger-from-events';
import { compareLedgerEntries } from './ledger-order';
import { reversalPlaceholder } from './ledger-reversal';
import { TaxPeriod } from './tax-period';

const GSTIN = '29AAPFU0939F1ZV';
const EVENT = '55555555-5555-4555-8555-555555555555';

describe('rateBucketsFromBreakup', () => {
  it('folds CGST and SGST into one bucket and keeps exempt and nil apart', () => {
    const buckets = rateBucketsFromBreakup(
      [
        ...intraBreakup(10_000n),
        ...intraBreakup(5_000n, 500n),
        { taxType: 'CGST', rateBasisPoints: '0', taxableAmount: inr(300), taxAmount: inr(0) },
        { taxType: 'SGST', rateBasisPoints: '0', taxableAmount: inr(300), taxAmount: inr(0) },
        { taxType: 'NONE', rateBasisPoints: '0', taxableAmount: inr(700), taxAmount: inr(0) },
        { taxType: 'bogus', rateBasisPoints: '1', taxableAmount: inr(1), taxAmount: inr(0) },
      ],
      'INR',
    );
    expect(
      buckets.map((b) => [
        b.kind,
        b.rateBasisPoints,
        b.taxable.amount,
        b.cgst.amount,
        b.sgst.amount,
      ]),
    ).toEqual([
      ['taxable', 500n, 5_000n, 125n, 125n],
      ['taxable', 1800n, 10_000n, 900n, 900n],
      ['nil', 0n, 300n, 0n, 0n],
      ['exempt', 0n, 700n, 0n, 0n],
    ]);
    const sums = sumBuckets(buckets, 'INR');
    expect(sums.taxable.amount).toBe(16_000n);
    expect(sums.cgst.amount).toBe(1025n);
    const vat = rateBucketsFromBreakup(
      [
        {
          taxType: 'VAT',
          rateBasisPoints: '1800',
          taxableAmount: inr(10_000),
          taxAmount: inr(1800),
        },
      ],
      'INR',
    );
    expect(vat).toEqual([
      expect.objectContaining({
        kind: 'taxable',
        rateBasisPoints: 1800n,
        igst: Money.of(1800, 'INR'),
      }),
    ]);
    const exportLike = zeroRatedAsTaxable([
      ...rateBucketsFromBreakup(interBreakup(1_000n, 0n), 'INR'),
      ...rateBucketsFromBreakup(
        [{ taxType: 'CESS', rateBasisPoints: '0', taxableAmount: inr(1_000), taxAmount: inr(5) }],
        'INR',
      ),
    ]);
    expect(exportLike).toEqual([
      expect.objectContaining({
        kind: 'taxable',
        rateBasisPoints: 0n,
        taxable: Money.of(2_000, 'INR'),
        cess: Money.of(5, 'INR'),
      }),
    ]);
    const twoRates = zeroRatedAsTaxable(
      rateBucketsFromBreakup([...interBreakup(5_000n, 1800n), ...interBreakup(1_000n, 0n)], 'INR'),
    );
    expect(twoRates.map((b) => [b.kind, b.rateBasisPoints])).toEqual([
      ['taxable', 0n],
      ['taxable', 1800n],
    ]);
  });

  it('snaps the floored 0.125% halves back to the 0.25% slab', () => {
    const buckets = rateBucketsFromBreakup(
      [
        {
          taxType: 'CGST',
          rateBasisPoints: '12',
          taxableAmount: inr(100_000),
          taxAmount: inr(125),
        },
        {
          taxType: 'SGST',
          rateBasisPoints: '12',
          taxableAmount: inr(100_000),
          taxAmount: inr(125),
        },
      ],
      'INR',
    );
    expect(buckets[0]?.rateBasisPoints).toBe(25n);
  });

  it('attaches cess to the bucket with the same taxable value, else shares it by weight', () => {
    const exact = rateBucketsFromBreakup(
      [
        ...interBreakup(10_000n, 2800n),
        {
          taxType: 'CESS',
          rateBasisPoints: '1200',
          taxableAmount: inr(10_000),
          taxAmount: inr(1200),
        },
      ],
      'INR',
    );
    expect(exact[0]?.cess.amount).toBe(1200n);
    const shared = rateBucketsFromBreakup(
      [
        ...interBreakup(10_000n, 2800n),
        ...interBreakup(30_000n, 1800n),
        {
          taxType: 'CESS',
          rateBasisPoints: '100',
          taxableAmount: inr(40_000),
          taxAmount: inr(401),
        },
      ],
      'INR',
    );
    expect(shared.map((b) => b.cess.amount)).toEqual([301n, 100n]);
    const lonely = rateBucketsFromBreakup(
      [{ taxType: 'CESS', rateBasisPoints: '0', taxableAmount: inr(500), taxAmount: inr(50) }],
      'INR',
    );
    expect(lonely).toEqual([
      expect.objectContaining({ kind: 'taxable', rateBasisPoints: 0n, cess: Money.of(50, 'INR') }),
    ]);
    const zeroWeights = rateBucketsFromBreakup(
      [
        ...interBreakup(0n, 1800n),
        ...interBreakup(0n, 500n),
        { taxType: 'CESS', rateBasisPoints: '100', taxableAmount: inr(9), taxAmount: inr(9) },
      ],
      'INR',
    );
    expect(zeroWeights.reduce((a, b) => a + b.cess.amount, 0n)).toBe(9n);
  });

  it('infers buckets from lines when the breakup is missing', () => {
    const lines = [
      { taxableAmount: inr(10_000), taxAmount: inr(1800) },
      { taxableAmount: inr(10_000), taxAmount: inr(500) },
      { taxableAmount: inr(0), taxAmount: inr(0) },
    ];
    const intra = rateBucketsFromLines(lines, false, 'INR');
    expect(intra.map((b) => [b.rateBasisPoints, b.cgst.amount, b.sgst.amount])).toEqual([
      [500n, 250n, 250n],
      [1800n, 900n, 900n],
      [0n, 0n, 0n],
    ]);
    expect(intra[2]?.kind).toBe('nil');
    const inter = rateBucketsFromLines(lines.slice(0, 1), true, 'INR');
    expect(inter[0]?.igst.amount).toBe(1800n);
  });
});

describe('classifySupply', () => {
  const taxable = rateBucketsFromBreakup(intraBreakup(10_000n), 'INR');
  const base = {
    placeOfSupply: '27',
    counterpartyGstin: null,
    isInterState: false,
    total: Money.of(11_800, 'INR'),
    buckets: taxable,
  };

  it('picks the GSTR-1 section', () => {
    expect(classifySupply(base)).toBe('b2cs');
    expect(classifySupply({ ...base, counterpartyGstin: GSTIN })).toBe('b2b');
    expect(classifySupply({ ...base, placeOfSupply: '96' })).toBe('export');
    expect(
      classifySupply({ ...base, isInterState: true, total: Money.of(B2CL_THRESHOLD_MINOR, 'INR') }),
    ).toBe('b2cs');
    expect(
      classifySupply({
        ...base,
        isInterState: true,
        total: Money.of(B2CL_THRESHOLD_MINOR + 1n, 'INR'),
      }),
    ).toBe('b2cl');
    const nil = rateBucketsFromBreakup(intraBreakup(10_000n, 0n), 'INR');
    expect(classifySupply({ ...base, buckets: nil })).toBe('nil');
    const exempt = rateBucketsFromBreakup(
      [{ taxType: 'NONE', rateBasisPoints: '0', taxableAmount: inr(1), taxAmount: inr(0) }],
      'INR',
    );
    expect(classifySupply({ ...base, buckets: exempt })).toBe('exempt');
    expect(classifySupply({ ...base, buckets: [] })).toBe('exempt');
  });
});

describe('ledger entries from events', () => {
  it('builds an invoice row with period, category, heads, buckets and HSN lines', () => {
    const entry = ledgerEntryFromInvoiceIssued(invoiceIssuedPayload(), {
      eventId: EVENT,
      counterpartyGstin: GSTIN,
    });
    expect(entry.period.toString()).toBe('2026-04');
    expect(entry).toMatchObject({
      id: EVENT,
      documentType: 'invoice',
      documentNumber: 'INV/2026-27/0001',
      counterpartyId: FIXTURE_CUSTOMER,
      counterpartyGstin: GSTIN,
      placeOfSupply: '27',
      supplyCategory: 'b2b',
      reverseCharge: false,
      isInterState: false,
      reversedBy: null,
    });
    expect(entry.taxable.amount).toBe(100_000n);
    expect(entry.cgst.amount).toBe(9_000n);
    expect(entry.sgst.amount).toBe(9_000n);
    expect(entry.igst.isZero()).toBe(true);
    expect(entry.total.amount).toBe(118_000n);
    expect(entry.hsnLines).toEqual([
      expect.objectContaining({
        hsnSac: '0902',
        description: 'Assam tea 500 g',
        taxable: Money.of(100_000, 'INR'),
      }),
    ]);
    expect(entry.hsnLines[0]?.quantity?.toString()).toBe('2 pcs');
    expect(isReversed(entry)).toBe(false);
    expect(reverseEntry(entry, 'void-1').reversedBy).toBe('void-1');
  });

  it('assigns the period in the business time zone and falls back to line-derived buckets', () => {
    const base = invoiceIssuedPayload({ issuedAt: '2026-04-30T18:30:00.000Z' });
    const lateNight = ledgerEntryFromInvoiceIssued(
      { ...base, taxBreakup: [] },
      { eventId: EVENT, counterpartyGstin: null },
    );
    expect(lateNight.period.toString()).toBe('2026-05');
    expect(lateNight.rateBuckets[0]?.rateBasisPoints).toBe(1800n);
    expect(lateNight.supplyCategory).toBe('b2cs');
    const utc = ledgerEntryFromInvoiceIssued(
      invoiceIssuedPayload({ issuedAt: '2026-04-30T18:30:00.000Z' }),
      {
        eventId: EVENT,
        counterpartyGstin: null,
        timeZone: 'UTC',
      },
    );
    expect(utc.period.toString()).toBe('2026-04');
    const unit = ledgerEntryFromInvoiceIssued(
      invoiceIssuedPayload({
        lines: [
          {
            lineId: 'l',
            productId: null,
            variantId: null,
            categoryId: null,
            description: 'x',
            hsnSac: null,
            quantity: { scaled: '1000', unit: 'bottle' },
            unitPrice: inr(1),
            discount: inr(0),
            taxableAmount: inr(1),
            taxAmount: inr(0),
            total: inr(1),
          },
        ],
      }),
      { eventId: EVENT, counterpartyGstin: null },
    );
    expect(unit.hsnLines[0]?.quantity?.unit).toBe('unit');
  });

  it('credit notes inherit place of supply, GSTIN and section from the invoice row', () => {
    const invoice = ledgerEntryFromInvoiceIssued(
      invoiceIssuedPayload({ interState: true, taxable: 20_000_000n }),
      {
        eventId: EVENT,
        counterpartyGstin: null,
      },
    );
    expect(invoice.supplyCategory).toBe('b2cl');
    const note = ledgerEntryFromCreditNoteIssued(creditNoteIssuedPayload({ interState: true }), {
      eventId: 'evt-cn',
      counterpartyGstin: null,
      original: invoice,
    });
    expect(note).toMatchObject({
      documentType: 'credit_note',
      placeOfSupply: '29',
      supplyCategory: 'b2cl',
      isInterState: true,
      counterpartyGstin: null,
      hsnLines: [],
    });
    expect(note.igst.amount).toBe(1800n);
    expect(note.total.amount).toBe(11_800n);
    const orphan = ledgerEntryFromCreditNoteIssued(creditNoteIssuedPayload(), {
      eventId: 'evt-cn',
      counterpartyGstin: GSTIN,
      original: null,
    });
    expect(orphan.supplyCategory).toBe('b2b');
    expect(orphan.placeOfSupply).toBeNull();
    const fromB2cs = ledgerEntryFromCreditNoteIssued(creditNoteIssuedPayload(), {
      eventId: 'evt-cn',
      counterpartyGstin: null,
      original: { ...invoice, supplyCategory: 'b2cs', counterpartyGstin: null },
    });
    expect(fromB2cs.supplyCategory).toBe('b2cs');
  });

  it('vendor bills record input tax with the vendor GSTIN and reverse charge flag', () => {
    const bill = ledgerEntryFromVendorBillRecorded(
      vendorBillRecordedPayload({ reverseCharge: true }),
      {
        eventId: 'evt-vb',
        counterpartyGstin: GSTIN,
      },
    );
    expect(bill).toMatchObject({
      documentType: 'vendor_bill',
      documentNumber: 'VB-77',
      placeOfSupply: null,
      supplyCategory: 'b2b',
      reverseCharge: true,
      isInterState: false,
    });
    expect(bill.period.toString()).toBe('2026-04');
    expect(bill.cgst.amount).toBe(4_500n);
    expect(bill.hsnLines[0]).toMatchObject({ hsnSac: null, description: 'Tea leaves bulk' });
    expect(bill.hsnLines[0]?.quantity?.toString()).toBe('10 kg');
    const noBreakup = ledgerEntryFromVendorBillRecorded(
      { ...vendorBillRecordedPayload(), taxBreakup: [] },
      { eventId: 'e', counterpartyGstin: null },
    );
    expect(noBreakup.rateBuckets[0]?.rateBasisPoints).toBe(1800n);
    expect(noBreakup.supplyCategory).toBe('b2cs');
  });

  it('exposes guards and refs', () => {
    expect(documentRef('invoice', 'x')).toEqual({ documentType: 'invoice', documentId: 'x' });
    expect(isDocumentType('debit_note')).toBe(true);
    expect(isDocumentType('receipt')).toBe(false);
    expect(isSupplyCategory('b2cl')).toBe(true);
    expect(isSupplyCategory('b2x')).toBe(false);
    expect(isBucketKind('nil')).toBe(true);
    expect(isBucketKind('zero')).toBe(false);
  });
});

describe('ledger rows: currency, voids and order', () => {
  it('admits rupee documents only', () => {
    expect(LEDGER_CURRENCY).toBe('INR');
    expect(requireLedgerCurrency('INR', 'doc-1').ok).toBe(true);
    expect(requireLedgerCurrency('inr', 'doc-1').ok).toBe(true);
    const usd = requireLedgerCurrency('USD', 'doc-1');
    expect(!usd.ok && usd.error).toMatchObject({
      code: TaxErrors.CurrencyMismatch.code,
      details: { documentId: 'doc-1', expected: 'INR', got: 'USD' },
    });
  });

  it('parks a void as a reversed, zero, exempt row in the void period', () => {
    const org = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    const row = reversalPlaceholder(org, documentRef('invoice', 'inv-9'), {
      reversedBy: 'void-1',
      occurredAt: new Date('2026-05-02T04:00:00.000Z'),
      period: TaxPeriod.unsafe('2026-05'),
    });
    expect(row).toMatchObject({
      id: 'void-1',
      organizationId: org,
      documentType: 'invoice',
      documentId: 'inv-9',
      documentNumber: 'inv-9',
      supplyCategory: 'exempt',
      placeOfSupply: null,
      rateBuckets: [],
      hsnLines: [],
      reversedBy: 'void-1',
    });
    expect(isReversed(row)).toBe(true);
    expect(row.total.equals(Money.zero('INR'))).toBe(true);
    expect(row.period.toString()).toBe('2026-05');
  });

  it('orders rows by date, then number, then id', () => {
    const base = ledgerEntryFromInvoiceIssued(invoiceIssuedPayload(), {
      eventId: EVENT,
      counterpartyGstin: null,
    });
    const rows = [
      { ...base, id: 'b', documentNumber: 'INV-2' },
      { ...base, id: 'a', documentNumber: 'INV-2' },
      { ...base, id: 'c', documentNumber: 'INV-1' },
      { ...base, id: 'd', occurredAt: new Date('2026-04-01T00:00:00.000Z') },
    ].sort(compareLedgerEntries);
    expect(rows.map((r) => r.id)).toEqual(['d', 'c', 'a', 'b']);
  });
});

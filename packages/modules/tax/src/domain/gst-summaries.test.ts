import { Money, Quantity } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  creditNoteIssuedPayload,
  inr,
  interBreakup,
  intraBreakup,
  invoiceIssuedPayload,
  vendorBillRecordedPayload,
} from './fixtures';
import { reverseEntry, type GstLedgerEntry } from './gst-ledger';
import {
  ledgerEntryFromCreditNoteIssued,
  ledgerEntryFromInvoiceIssued,
  ledgerEntryFromVendorBillRecorded,
} from './ledger-from-events';
import { buildGstr1Summary } from './gstr1';
import { GSTN_JSON_VERSION, exportGstr1Json } from './gstr1-export';
import { buildGstr3bSummary, taxOf } from './gstr3b';
import { buildHsnSummary, splitLineTax, uqcFor } from './hsn-summary';
import { TaxPeriod } from './tax-period';

const GSTIN_A = '29AAPFU0939F1ZV';
const GSTIN_B = '07AABCU9603R1ZM';
const APRIL = TaxPeriod.unsafe('2026-04');
let seq = 0;
const evt = () => `66666666-6666-4666-8666-${String(++seq).padStart(12, '0')}`;

/** The first item, or a failed test: narrows without a non-null assertion. */
function first<T>(items: readonly T[]): T {
  const [item] = items;
  if (item === undefined) throw new Error('expected at least one item');
  return item;
}

function fixtureLedger(): GstLedgerEntry[] {
  const b2b = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'inv-b2b',
      invoiceNumber: 'INV-1',
      interState: true,
      taxable: 100_000n,
    }),
    { eventId: evt(), counterpartyGstin: GSTIN_A },
  );
  const b2bAgain = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'inv-b2b-2',
      invoiceNumber: 'INV-2',
      taxable: 50_000n,
      taxBreakup: [
        ...intraBreakup(50_000n, 500n),
        { taxType: 'CGST', rateBasisPoints: '0', taxableAmount: inr(2_000), taxAmount: inr(0) },
        { taxType: 'SGST', rateBasisPoints: '0', taxableAmount: inr(2_000), taxAmount: inr(0) },
      ],
    }),
    { eventId: evt(), counterpartyGstin: GSTIN_B },
  );
  const b2cl = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'inv-b2cl',
      invoiceNumber: 'INV-3',
      interState: true,
      taxable: 20_000_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const b2cs1 = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'inv-b2cs-1',
      invoiceNumber: 'INV-4',
      taxable: 10_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const b2cs2 = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'inv-b2cs-2',
      invoiceNumber: 'INV-5',
      taxable: 30_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const exported = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'inv-exp',
      invoiceNumber: 'INV-6',
      placeOfSupplyStateCode: '96',
      taxBreakup: interBreakup(500_000n, 0n),
      taxable: 500_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const exempt = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'inv-exempt',
      invoiceNumber: 'INV-7',
      taxable: 8_000n,
      taxBreakup: [
        { taxType: 'NONE', rateBasisPoints: '0', taxableAmount: inr(8_000), taxAmount: inr(0) },
      ],
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const voided = reverseEntry(
    ledgerEntryFromInvoiceIssued(
      invoiceIssuedPayload({ invoiceId: 'inv-void', invoiceNumber: 'INV-8', taxable: 999_999n }),
      {
        eventId: evt(),
        counterpartyGstin: GSTIN_A,
      },
    ),
    'void-event',
  );
  const march = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'inv-march',
      invoiceNumber: 'INV-0',
      issuedAt: '2026-03-10T10:00:00.000Z',
    }),
    { eventId: evt(), counterpartyGstin: GSTIN_A },
  );
  const creditB2b = ledgerEntryFromCreditNoteIssued(
    creditNoteIssuedPayload({
      creditNoteId: 'cn-1',
      invoiceId: 'inv-b2b',
      interState: true,
      taxable: 10_000n,
    }),
    { eventId: evt(), counterpartyGstin: GSTIN_A, original: b2b },
  );
  const creditB2c = ledgerEntryFromCreditNoteIssued(
    creditNoteIssuedPayload({
      creditNoteId: 'cn-2',
      invoiceId: 'inv-b2cs-1',
      taxable: 1_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null, original: b2cs1 },
  );
  const billLocal = ledgerEntryFromVendorBillRecorded(
    vendorBillRecordedPayload({ billId: 'vb-1', taxable: 50_000n }),
    {
      eventId: evt(),
      counterpartyGstin: GSTIN_B,
    },
  );
  const billRcm = ledgerEntryFromVendorBillRecorded(
    vendorBillRecordedPayload({
      billId: 'vb-2',
      taxable: 20_000n,
      interState: true,
      reverseCharge: true,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const billExempt = ledgerEntryFromVendorBillRecorded(
    vendorBillRecordedPayload({
      billId: 'vb-3',
      taxable: 3_000n,
      taxBreakup: [
        { taxType: 'NONE', rateBasisPoints: '0', taxableAmount: inr(3_000), taxAmount: inr(0) },
      ],
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  return [
    b2b,
    b2bAgain,
    b2cl,
    b2cs1,
    b2cs2,
    exported,
    exempt,
    voided,
    march,
    creditB2b,
    creditB2c,
    billLocal,
    billRcm,
    billExempt,
  ];
}

describe('buildGstr1Summary', () => {
  const summary = buildGstr1Summary(APRIL, fixtureLedger());

  it('groups B2B invoices by GSTIN with rate-wise items', () => {
    expect(summary.b2b.map((g) => g.gstin)).toEqual([GSTIN_B, GSTIN_A]);
    const a = summary.b2b.find((g) => g.gstin === GSTIN_A);
    expect(a?.documents.map((d) => d.documentNumber)).toEqual(['INV-1']);
    expect(a?.documents[0]?.items).toEqual([
      expect.objectContaining({
        rateBasisPoints: 1800n,
        taxable: Money.of(100_000, 'INR'),
        igst: Money.of(18_000, 'INR'),
      }),
    ]);
    const b = summary.b2b.find((g) => g.gstin === GSTIN_B);
    expect(b?.documents[0]?.items.map((i) => i.rateBasisPoints)).toEqual([500n]);
  });

  it('places large inter-state B2C invoices in B2CL and aggregates the rest per rate', () => {
    expect(summary.b2cl).toEqual([expect.objectContaining({ placeOfSupply: '29' })]);
    expect(summary.b2cl[0]?.documents[0]?.documentNumber).toBe('INV-3');
    // INV-4 and INV-5 less the credit note on INV-4: notes on small B2C supplies net into table 7.
    expect(summary.b2cs).toEqual([
      expect.objectContaining({
        placeOfSupply: '27',
        supplyType: 'INTRA',
        rateBasisPoints: 1800n,
        taxable: Money.of(39_000, 'INR'),
        cgst: Money.of(3_510, 'INR'),
        sgst: Money.of(3_510, 'INR'),
      }),
    ]);
  });

  it('lists exports, notes and the nil table, excluding voided and other-period rows', () => {
    expect(summary.exports.map((d) => d.documentNumber)).toEqual(['INV-6']);
    expect(summary.cdnr).toEqual([expect.objectContaining({ gstin: GSTIN_A })]);
    expect(summary.cdnr[0]?.documents[0]?.supplyCategory).toBe('b2b');
    // The only unregistered note amends a B2CS invoice: it is netted into B2CS, never listed in CDNUR.
    expect(summary.cdnur).toEqual([]);
    expect(summary.nil.map((r) => [r.supplyType, r.nilRated.amount, r.exempt.amount])).toEqual([
      ['INTRB2B', 0n, 0n],
      ['INTRAB2B', 2_000n, 0n],
      ['INTRB2C', 0n, 0n],
      ['INTRAB2C', 0n, 8_000n],
    ]);
    expect(summary.totals.invoices).toBe(7);
    expect(summary.totals.creditNotes).toBe(2);
    expect(summary.totals.debitNotes).toBe(0);
    // taxable: 100000 + 52000 + 20000000 + 10000 + 30000 + 500000 + 8000 - 10000 - 1000
    expect(summary.totals.taxable.amount).toBe(20_689_000n);
    expect(summary.totals.igst.amount).toBe(18_000n + 3_600_000n - 1_800n);
    expect(summary.totals.cgst.amount).toBe(1_250n + 900n + 2_700n - 90n);
    expect(summary.hsn.rows.length).toBeGreaterThan(0);
  });

  it('is empty for a period without documents', () => {
    const empty = buildGstr1Summary(TaxPeriod.unsafe('2030-01'), fixtureLedger());
    expect(empty.b2b).toEqual([]);
    expect(empty.totals.invoices).toBe(0);
    expect(empty.totals.value.isZero()).toBe(true);
    expect(empty.nil).toHaveLength(4);
  });
});

describe('buildGstr1Summary ordering with several groups', () => {
  const b2clDelhi = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'o-1',
      invoiceNumber: 'O-1',
      interState: true,
      placeOfSupplyStateCode: '07',
      taxable: 20_000_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const b2clKarnataka = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'o-2',
      invoiceNumber: 'O-2',
      interState: true,
      taxable: 20_000_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const b2csFive = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'o-3',
      invoiceNumber: 'O-3',
      taxable: 1_000n,
      rateBp: 500n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const b2csInter = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'o-4',
      invoiceNumber: 'O-4',
      interState: true,
      taxable: 1_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const b2csEighteen = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'o-5',
      invoiceNumber: 'O-5',
      taxable: 1_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const noteA = ledgerEntryFromCreditNoteIssued(creditNoteIssuedPayload({ creditNoteId: 'n-a' }), {
    eventId: evt(),
    counterpartyGstin: GSTIN_A,
    original: null,
  });
  const noteB = ledgerEntryFromCreditNoteIssued(creditNoteIssuedPayload({ creditNoteId: 'n-b' }), {
    eventId: evt(),
    counterpartyGstin: GSTIN_B,
    original: null,
  });
  const debit: GstLedgerEntry = {
    ...noteA,
    documentType: 'debit_note',
    documentId: 'd-1',
    documentNumber: 'DN-1',
  };
  const summary = buildGstr1Summary(APRIL, [
    b2clKarnataka,
    b2clDelhi,
    b2csEighteen,
    b2csInter,
    b2csFive,
    noteB,
    noteA,
    debit,
  ]);

  it('orders groups and rows deterministically and counts debit notes on the plus side', () => {
    expect(summary.b2cl.map((g) => g.placeOfSupply)).toEqual(['07', '29']);
    expect(summary.b2cs.map((r) => [r.placeOfSupply, r.supplyType, r.rateBasisPoints])).toEqual([
      ['27', 'INTRA', 500n],
      ['27', 'INTRA', 1800n],
      ['29', 'INTER', 1800n],
    ]);
    expect(summary.cdnr.map((g) => g.gstin)).toEqual([GSTIN_B, GSTIN_A]);
    expect(summary.cdnr[1]?.documents.map((d) => d.documentType)).toEqual([
      'credit_note',
      'debit_note',
    ]);
    expect(summary.totals).toMatchObject({ invoices: 5, creditNotes: 2, debitNotes: 1 });
    // two credit notes subtract, the debit note adds back one
    expect(summary.totals.taxable.amount).toBe(20_000_000n * 2n + 3_000n - 10_000n);
    const json = exportGstr1Json(summary, GSTIN_A);
    expect(json.cdnr[1]?.nt.map((n) => n.ntty)).toEqual(['C', 'D']);
    expect(json.b2cs.map((r) => r.sply_ty)).toEqual(['INTRA', 'INTRA', 'INTER']);
    expect(json.b2cs[2]).toMatchObject({ iamt: 1.8 });
  });
});

describe('buildGstr1Summary note routing', () => {
  const b2clSale = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'r-b2cl',
      invoiceNumber: 'R-1',
      interState: true,
      taxable: 20_000_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const b2clNote = ledgerEntryFromCreditNoteIssued(
    creditNoteIssuedPayload({
      creditNoteId: 'rn-b2cl',
      invoiceId: 'r-b2cl',
      interState: true,
      taxable: 1_000_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null, original: b2clSale },
  );
  const smallSale = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'r-b2cs',
      invoiceNumber: 'R-2',
      taxable: 10_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const marchSale = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'r-b2cs-march',
      invoiceNumber: 'R-0',
      taxable: 50_000n,
      customerId: null,
      issuedAt: '2026-03-10T10:00:00.000Z',
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  // An April refund on a March sale, larger than April's small B2C sales at that rate.
  const refund = ledgerEntryFromCreditNoteIssued(
    creditNoteIssuedPayload({
      creditNoteId: 'rn-b2cs',
      invoiceId: 'r-b2cs-march',
      taxable: 30_000n,
      customerId: null,
    }),
    { eventId: evt(), counterpartyGstin: null, original: marchSale },
  );
  const zeroRate = (taxable: number) => [
    {
      taxType: 'CGST' as const,
      rateBasisPoints: '0',
      taxableAmount: inr(taxable),
      taxAmount: inr(0),
    },
    {
      taxType: 'SGST' as const,
      rateBasisPoints: '0',
      taxableAmount: inr(taxable),
      taxAmount: inr(0),
    },
  ];
  const nilSale = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({
      invoiceId: 'r-nil',
      invoiceNumber: 'R-3',
      taxable: 5_000n,
      customerId: null,
      taxBreakup: zeroRate(5_000),
    }),
    { eventId: evt(), counterpartyGstin: null },
  );
  const nilNote = ledgerEntryFromCreditNoteIssued(
    creditNoteIssuedPayload({
      creditNoteId: 'rn-nil',
      invoiceId: 'r-nil',
      customerId: null,
      taxBreakup: zeroRate(2_000),
    }),
    { eventId: evt(), counterpartyGstin: null, original: nilSale },
  );
  const b2bSale = ledgerEntryFromInvoiceIssued(
    invoiceIssuedPayload({ invoiceId: 'r-b2b', invoiceNumber: 'R-4' }),
    { eventId: evt(), counterpartyGstin: GSTIN_A },
  );
  const b2bNote = ledgerEntryFromCreditNoteIssued(
    creditNoteIssuedPayload({ creditNoteId: 'rn-b2b', invoiceId: 'r-b2b' }),
    { eventId: evt(), counterpartyGstin: GSTIN_A, original: b2bSale },
  );
  const summary = buildGstr1Summary(APRIL, [
    b2clSale,
    b2clNote,
    smallSale,
    marchSale,
    refund,
    nilSale,
    nilNote,
    b2bSale,
    b2bNote,
  ]);

  it('lists notes on B2B supplies in CDNR and notes on B2CL supplies in CDNUR, nothing else', () => {
    expect(summary.cdnr.map((g) => [g.gstin, g.documents.map((d) => d.documentId)])).toEqual([
      [GSTIN_A, ['rn-b2b']],
    ]);
    expect(summary.cdnur.map((d) => d.documentId)).toEqual(['rn-b2cl']);
    expect(exportGstr1Json(summary, GSTIN_A).cdnur).toEqual([
      expect.objectContaining({ typ: 'B2CL', ntty: 'C', pos: '29', val: 11_800 }),
    ]);
  });

  it('nets notes on small B2C supplies into B2CS, even below zero', () => {
    expect(summary.b2cs).toEqual([
      expect.objectContaining({
        placeOfSupply: '27',
        supplyType: 'INTRA',
        rateBasisPoints: 1800n,
        taxable: Money.of(10_000 - 30_000, 'INR'),
        cgst: Money.of(900 - 2_700, 'INR'),
        sgst: Money.of(900 - 2_700, 'INR'),
      }),
    ]);
    expect(exportGstr1Json(summary, GSTIN_A).b2cs).toEqual([
      expect.objectContaining({ sply_ty: 'INTRA', txval: -200, camt: -18, samt: -18 }),
    ]);
  });

  it('adjusts only the nil table for notes on nil-rated supplies', () => {
    const intraB2c = summary.nil.find((r) => r.supplyType === 'INTRAB2C');
    expect(intraB2c?.nilRated.amount).toBe(5_000n - 2_000n);
    expect(summary.totals.creditNotes).toBe(4);
  });
});

describe('buildGstr3bSummary', () => {
  const summary = buildGstr3bSummary(APRIL, fixtureLedger());

  it('reports outward supplies net of credit notes and inward reverse charge', () => {
    expect(summary.outward.taxable.taxable.amount).toBe(
      100_000n + 50_000n + 20_000_000n + 10_000n + 30_000n - 10_000n - 1_000n,
    );
    expect(summary.outward.taxable.igst.amount).toBe(18_000n + 3_600_000n - 1_800n);
    expect(summary.outward.zeroRated.taxable.amount).toBe(500_000n);
    expect(summary.outward.zeroRated.igst.isZero()).toBe(true);
    expect(summary.outward.nilExempt.taxable.amount).toBe(2_000n + 8_000n);
    expect(summary.outward.inwardReverseCharge).toMatchObject({
      taxable: Money.of(20_000, 'INR'),
      igst: Money.of(3_600, 'INR'),
    });
    expect(taxOf(summary.outward.nonGst).isZero()).toBe(true);
  });

  it('computes ITC and the statutory set-off', () => {
    expect(summary.itc.allOther.cgst.amount).toBe(4_500n);
    expect(summary.itc.inwardReverseCharge.igst.amount).toBe(3_600n);
    expect(summary.itc.net.igst.amount).toBe(3_600n);
    expect(summary.exemptInward.amount).toBe(3_000n);
    expect(summary.payable.igst.output.amount).toBe(18_000n + 3_600_000n - 1_800n + 3_600n);
    expect(summary.payable.igst.netPayable.amount).toBe(18_000n + 3_600_000n - 1_800n);
    expect(summary.payable.cgst).toMatchObject({
      output: Money.of(1_250 + 900 + 2_700 - 90, 'INR'),
      itc: Money.of(4_500, 'INR'),
    });
    expect(summary.payable.cgst.netPayable.amount).toBe(260n);
    expect(summary.payable.cgst.carriedForward.isZero()).toBe(true);
    expect(summary.counts).toEqual({ invoices: 7, creditNotes: 2, vendorBills: 3 });
  });

  it('carries excess ITC forward within the head and excludes supplier-side reverse charge tax', () => {
    const rcmSale = ledgerEntryFromInvoiceIssued(
      invoiceIssuedPayload({ reverseCharge: true, taxable: 1_000n }),
      {
        eventId: evt(),
        counterpartyGstin: GSTIN_A,
      },
    );
    const bill = ledgerEntryFromVendorBillRecorded(
      vendorBillRecordedPayload({ taxable: 100_000n }),
      { eventId: evt(), counterpartyGstin: GSTIN_B },
    );
    const summary2 = buildGstr3bSummary(APRIL, [rcmSale, bill]);
    expect(summary2.outward.taxable.taxable.amount).toBe(1_000n);
    expect(summary2.outward.taxable.cgst.isZero()).toBe(true);
    expect(summary2.payable.cgst.netPayable.isZero()).toBe(true);
    expect(summary2.payable.cgst.carriedForward.amount).toBe(9_000n);
  });
});

describe('buildGstr3bSummary set-off', () => {
  it('sets IGST credit off against CGST and SGST instead of carrying it forward', () => {
    const localSale = ledgerEntryFromInvoiceIssued(invoiceIssuedPayload({ taxable: 100_000n }), {
      eventId: evt(),
      counterpartyGstin: GSTIN_A,
    });
    const interStatePurchase = ledgerEntryFromVendorBillRecorded(
      vendorBillRecordedPayload({ taxable: 100_000n, interState: true }),
      { eventId: evt(), counterpartyGstin: GSTIN_B },
    );
    const summary = buildGstr3bSummary(APRIL, [localSale, interStatePurchase]);
    expect(summary.payable.cgst.output.amount).toBe(9_000n);
    expect(summary.payable.cgst.netPayable.isZero()).toBe(true);
    expect(summary.payable.sgst.netPayable.isZero()).toBe(true);
    expect(summary.payable.igst).toMatchObject({
      itc: Money.of(18_000, 'INR'),
      netPayable: Money.of(0, 'INR'),
      carriedForward: Money.of(0, 'INR'),
    });
  });

  it('pays reverse-charge tax in cash even with credit to spare', () => {
    const rcmBill = ledgerEntryFromVendorBillRecorded(
      vendorBillRecordedPayload({
        billId: 'vb-rcm',
        taxable: 20_000n,
        interState: true,
        reverseCharge: true,
      }),
      { eventId: evt(), counterpartyGstin: null },
    );
    const purchase = ledgerEntryFromVendorBillRecorded(
      vendorBillRecordedPayload({ billId: 'vb-local', taxable: 50_000n }),
      { eventId: evt(), counterpartyGstin: GSTIN_B },
    );
    const summary = buildGstr3bSummary(APRIL, [rcmBill, purchase]);
    expect(summary.payable.igst).toMatchObject({
      output: Money.of(3_600, 'INR'),
      itc: Money.of(3_600, 'INR'),
      netPayable: Money.of(3_600, 'INR'),
      carriedForward: Money.of(3_600, 'INR'),
    });
    expect(summary.payable.cgst.carriedForward.amount).toBe(4_500n);
  });
});

describe('buildHsnSummary', () => {
  it('aggregates per HSN, rate and unit with derived heads', () => {
    const summary = buildHsnSummary(APRIL, fixtureLedger());
    const tea = summary.rows.filter((r) => r.hsnSac === '0902');
    // 0%: the exempt invoice and the zero-rated export; 18%: the four taxed invoices.
    expect(tea.map((r) => [r.rateBasisPoints, r.uqc, r.documentCount])).toEqual([
      [0n, 'PCS', 2],
      [500n, 'PCS', 1],
      [1800n, 'PCS', 4],
    ]);
    const eighteen = first(tea.filter((r) => r.rateBasisPoints === 1800n));
    expect(eighteen.quantity?.toString()).toBe('8 pcs');
    expect(eighteen.taxable.amount).toBe(100_000n + 20_000_000n + 10_000n + 30_000n);
    expect(eighteen.igst.amount).toBe(18_000n + 3_600_000n);
    expect(eighteen.cgst.amount).toBe(900n + 2_700n);
    expect(summary.totals.cgst.amount).toBe(eighteen.cgst.amount + 1_250n);
    // the 5% invoice carries one mixed line: implied 4.8% snaps to the invoice's 5% bucket
    expect(tea.find((r) => r.rateBasisPoints === 500n)?.taxable.amount).toBe(50_000n);
  });

  it('includes credit notes as negatives when asked and derives cess shares', () => {
    const invoice = ledgerEntryFromInvoiceIssued(
      invoiceIssuedPayload({
        taxable: 10_000n,
        taxBreakup: [
          ...interBreakup(10_000n, 2800n),
          {
            taxType: 'CESS',
            rateBasisPoints: '1200',
            taxableAmount: inr(10_000),
            taxAmount: inr(1200),
          },
        ],
        lines: [
          {
            lineId: 'l1',
            productId: null,
            variantId: null,
            categoryId: null,
            description: 'Cola',
            hsnSac: '220210',
            quantity: { scaled: '12000', unit: 'l' },
            unitPrice: inr(1),
            discount: inr(0),
            taxableAmount: inr(10_000),
            taxAmount: inr(4000),
            total: inr(14_000),
          },
          {
            lineId: 'l2',
            productId: null,
            variantId: null,
            categoryId: null,
            description: 'Consulting',
            hsnSac: '998311',
            quantity: { scaled: '1000', unit: 'hr' },
            unitPrice: inr(1),
            discount: inr(0),
            taxableAmount: inr(0),
            taxAmount: inr(0),
            total: inr(0),
          },
        ],
      }),
      { eventId: evt(), counterpartyGstin: null },
    );
    const split = splitLineTax(invoice, first(invoice.hsnLines));
    expect(split).toEqual({ rateBasisPoints: 2800n, igst: 2800n, cgst: 0n, sgst: 0n, cess: 1200n });
    const summary = buildHsnSummary(APRIL, [invoice], {
      documentTypes: ['invoice', 'credit_note'],
    });
    expect(summary.rows.map((r) => [r.hsnSac, r.uqc, r.quantity?.toString() ?? null])).toEqual([
      ['220210', 'LTR', '12 l'],
      ['998311', 'NA', null],
    ]);
    expect(summary.rows[0]?.cess.amount).toBe(1200n);
    expect(uqcFor('0902', Quantity.of(1, 'kg'))).toBe('KGS');
    expect(uqcFor('0902', null)).toBe('OTH');
    expect(uqcFor('9983', Quantity.of(1))).toBe('NA');
  });

  it('splits intra-state line tax between CGST and SGST and keys unknown HSN under an empty code', () => {
    const invoice = ledgerEntryFromInvoiceIssued(
      invoiceIssuedPayload({ taxable: 10_001n, hsnSac: null }),
      {
        eventId: evt(),
        counterpartyGstin: null,
      },
    );
    const summary = buildHsnSummary(APRIL, [invoice]);
    expect(summary.rows[0]?.hsnSac).toBe('');
    const row = first(summary.rows);
    expect(row.cgst.amount + row.sgst.amount).toBe(1800n);
    const line = first(invoice.hsnLines);
    const noQuantity = { ...invoice, hsnLines: [{ ...line, quantity: null }] };
    expect(buildHsnSummary(APRIL, [noQuantity]).rows[0]?.uqc).toBe('OTH');
    const noBuckets = { ...invoice, rateBuckets: [] };
    expect(splitLineTax(noBuckets, line).rateBasisPoints).toBe(1800n);
  });
});

describe('exportGstr1Json', () => {
  const json = exportGstr1Json(buildGstr1Summary(APRIL, fixtureLedger()), GSTIN_A);

  it('matches the offline tool layout', () => {
    expect(json.gstin).toBe(GSTIN_A);
    expect(json.fp).toBe('042026');
    expect(json.version).toBe(GSTN_JSON_VERSION);
    expect(json.b2b[1]).toEqual({
      ctin: GSTIN_A,
      inv: [
        {
          inum: 'INV-1',
          idt: '15-04-2026',
          val: 1180,
          pos: '29',
          rchrg: 'N',
          inv_typ: 'R',
          itms: [{ num: 1, itm_det: { txval: 1000, rt: 18, iamt: 180, csamt: 0 } }],
        },
      ],
    });
    expect(json.b2b[0]?.inv[0]?.itms[0]?.itm_det).toEqual({
      txval: 500,
      rt: 5,
      camt: 12.5,
      samt: 12.5,
      csamt: 0,
    });
    expect(json.b2cl[0]).toMatchObject({ pos: '29', inv: [{ inum: 'INV-3', val: 236000 }] });
    expect(json.b2cl[0]?.inv[0]).not.toHaveProperty('pos');
    expect(json.b2cs).toEqual([
      {
        sply_ty: 'INTRA',
        pos: '27',
        typ: 'OE',
        txval: 390,
        rt: 18,
        camt: 35.1,
        samt: 35.1,
        csamt: 0,
      },
    ]);
    expect(json.exp).toEqual([
      {
        exp_typ: 'WOPAY',
        inv: [
          {
            inum: 'INV-6',
            idt: '15-04-2026',
            val: 5000,
            itms: [{ txval: 5000, rt: 0, iamt: 0, csamt: 0 }],
          },
        ],
      },
    ]);
    expect(json.cdnr[0]?.nt[0]).toMatchObject({
      ntty: 'C',
      nt_num: 'CN/2026-27/0001',
      nt_dt: '20-04-2026',
      val: 118,
      pos: '29',
    });
    expect(json.cdnur).toEqual([]);
    expect(json.nil.inv).toEqual([
      { sply_ty: 'INTRB2B', expt_amt: 0, nil_amt: 0, ngsup_amt: 0 },
      { sply_ty: 'INTRAB2B', expt_amt: 0, nil_amt: 20, ngsup_amt: 0 },
      { sply_ty: 'INTRB2C', expt_amt: 0, nil_amt: 0, ngsup_amt: 0 },
      { sply_ty: 'INTRAB2C', expt_amt: 80, nil_amt: 0, ngsup_amt: 0 },
    ]);
    expect(json.hsn.data[0]).toMatchObject({ num: 1, hsn_sc: '0902', uqc: 'PCS', rt: 0 });
    expect(json.hsn.data.every((r) => r.hsn_sc !== '')).toBe(true);
  });

  it('separates exports with payment of tax and typed notes against exports', () => {
    const paidExport = ledgerEntryFromInvoiceIssued(
      invoiceIssuedPayload({
        invoiceId: 'x1',
        placeOfSupplyStateCode: '96',
        interState: true,
        customerId: null,
      }),
      { eventId: evt(), counterpartyGstin: null },
    );
    const noteWp = ledgerEntryFromCreditNoteIssued(
      creditNoteIssuedPayload({ creditNoteId: 'cn-x', interState: true, customerId: null }),
      {
        eventId: evt(),
        counterpartyGstin: null,
        original: paidExport,
      },
    );
    const noteWop = ledgerEntryFromCreditNoteIssued(
      creditNoteIssuedPayload({
        creditNoteId: 'cn-y',
        taxBreakup: interBreakup(1_000n, 0n),
        customerId: null,
      }),
      { eventId: evt(), counterpartyGstin: null, original: paidExport },
    );
    const out = exportGstr1Json(buildGstr1Summary(APRIL, [paidExport, noteWp, noteWop]), GSTIN_A, {
      timeZone: 'UTC',
    });
    expect(out.exp).toEqual([expect.objectContaining({ exp_typ: 'WPAY' })]);
    expect(out.cdnur.map((n) => n.typ)).toEqual(['EXPWP', 'EXPWOP']);
    expect(out.hsn.data[0]?.qty).toBe(2);
  });
});

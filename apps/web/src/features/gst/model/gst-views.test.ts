import { type Gstr1SummaryDto, type Gstr3bSummaryDto } from '@pravah/tax';
import { describe, expect, it } from 'vitest';
import {
  cashPayable,
  defaultGstPeriod,
  filingChecklist,
  gstPeriodChoices,
  gstr1FileName,
  gstr1SectionRows,
  readGstPeriod,
} from './gst-views';

const inr = (amount: string) => ({ amount, currency: 'INR' });
const heads = (taxable: string, igst = '0', cgst = '0', sgst = '0', cess = '0') => ({
  taxable: inr(taxable),
  igst: inr(igst),
  cgst: inr(cgst),
  sgst: inr(sgst),
  cess: inr(cess),
});

describe('GST view models', () => {
  it('defaults to the month a business files now, and refuses future or malformed periods', () => {
    expect(defaultGstPeriod('2026-10-26')).toBe('2026-09');
    expect(defaultGstPeriod('2026-01-05')).toBe('2025-12');
    expect(readGstPeriod('2026-08', '2026-10-26')).toBe('2026-08');
    expect(readGstPeriod('2026-11', '2026-10-26')).toBe('2026-09');
    expect(readGstPeriod('2026-13', '2026-10-26')).toBe('2026-09');
    expect(gstPeriodChoices('2026-10-26').slice(0, 3)).toEqual(['2026-10', '2026-09', '2026-08']);
  });

  it('totals documents, taxable value and tax per GSTR-1 table', () => {
    const doc = (
      taxable: string,
      cgst: string,
      sgst: string,
    ): Gstr1SummaryDto['exports'][number] => ({
      documentType: 'invoice',
      documentId: taxable,
      documentNumber: `INV-${taxable}`,
      issuedAt: '2026-09-10T05:00:00.000Z',
      placeOfSupply: '27',
      reverseCharge: false,
      counterpartyGstin: '27ABCDE1234F1Z5',
      supplyCategory: 'b2b',
      value: inr(taxable),
      items: [{ ...heads(taxable, '0', cgst, sgst), kind: 'taxable', rateBasisPoints: 1800 }],
    });
    const summary: Gstr1SummaryDto = {
      period: '2026-09',
      b2b: [
        {
          gstin: '27ABCDE1234F1Z5',
          documents: [doc('100000', '9000', '9000'), doc('50000', '4500', '4500')],
        },
      ],
      b2cl: [],
      b2cs: [
        {
          ...heads('20000', '0', '1800', '1800'),
          placeOfSupply: '27',
          supplyType: 'INTRA',
          rateBasisPoints: 1800,
        },
      ],
      exports: [],
      cdnr: [],
      cdnur: [],
      nil: [{ supplyType: 'INTRAB2C', nilRated: inr('500'), exempt: inr('700'), nonGst: inr('0') }],
      hsn: { period: '2026-09', rows: [], totals: heads('0') },
      totals: {
        ...heads('170000'),
        invoices: 3,
        creditNotes: 0,
        debitNotes: 0,
        value: inr('200000'),
      },
    };
    const rows = gstr1SectionRows(summary);
    expect(rows.find((row) => row.section === 'b2b')).toEqual({
      section: 'b2b',
      documents: 2,
      taxable: inr('150000'),
      tax: inr('27000'),
    });
    expect(rows.find((row) => row.section === 'b2cs')).toMatchObject({
      documents: 1,
      tax: inr('3600'),
    });
    expect(rows.find((row) => row.section === 'nil')).toMatchObject({
      taxable: inr('1200'),
      tax: inr('0'),
    });
  });

  it('adds the cash payable of every head after set-off', () => {
    const head = (net: string) => ({
      output: inr('0'),
      itc: inr('0'),
      netPayable: inr(net),
      carriedForward: inr('0'),
    });
    const zeroHeads = heads('0');
    const summary: Gstr3bSummaryDto = {
      period: '2026-09',
      outward: {
        taxable: zeroHeads,
        zeroRated: zeroHeads,
        nilExempt: zeroHeads,
        inwardReverseCharge: zeroHeads,
        nonGst: zeroHeads,
      },
      itc: {
        inwardReverseCharge: zeroHeads,
        allOther: zeroHeads,
        reversed: zeroHeads,
        net: zeroHeads,
      },
      exemptInward: inr('0'),
      payable: { igst: head('100'), cgst: head('2500'), sgst: head('2500'), cess: head('0') },
      counts: { invoices: 0, creditNotes: 0, vendorBills: 0 },
    };
    expect(cashPayable(summary)).toEqual(inr('5100'));
  });

  it('lists what is left before filing, and drops GSTR-1 and 3B for composition dealers', () => {
    const regular = filingChecklist({
      hasGstin: true,
      documentCount: 12,
      pendingApprovals: 2,
      unmatchedLines: 0,
      periodLocked: false,
      composition: false,
    });
    expect(regular.map((item) => [item.key, item.state])).toEqual([
      ['gstin', 'done'],
      ['documents', 'done'],
      ['approvals', 'attention'],
      ['reconciled', 'done'],
      ['locked', 'attention'],
      ['gstr1', 'attention'],
      ['gstr3b', 'attention'],
    ]);
    const composition = filingChecklist({
      hasGstin: false,
      documentCount: 0,
      pendingApprovals: null,
      unmatchedLines: null,
      periodLocked: true,
      composition: true,
    });
    expect(composition.map((item) => [item.key, item.state])).toEqual([
      ['gstin', 'blocked'],
      ['documents', 'attention'],
      ['approvals', 'attention'],
      ['reconciled', 'attention'],
      ['locked', 'done'],
    ]);
  });

  it('names the export the way the GSTN offline tool expects', () => {
    expect(gstr1FileName('27ABCDE1234F1Z5', '2026-09')).toBe('GSTR1_27ABCDE1234F1Z5_092026.json');
  });
});

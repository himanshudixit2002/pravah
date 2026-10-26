import { describe, expect, it } from 'vitest';
import { addMeasures, emptyMeasures, netSales, netTaxableSales } from './measures';
import {
  adjustmentMeasures,
  aggregateInvoiceLines,
  invoiceContribution,
  invoiceStub,
  isCounted,
  outstandingOf,
  settlesInvoice,
} from './sales';
import {
  BRANCH_1,
  CUSTOMER_1,
  ORG_A,
  PRODUCT_1,
  PRODUCT_2,
  aPayment,
  anInvoice,
} from './testing/fixtures';

function line(productId: string | null, variantId: string | null, scaled: string, total: string) {
  return {
    productId,
    variantId,
    description: `item ${productId ?? 'free'}`,
    quantity: { scaled, unit: 'pcs' },
    total: { amount: total },
  };
}

describe('aggregateInvoiceLines', () => {
  it('sums lines per product and variant and skips free-text lines', () => {
    const lines = aggregateInvoiceLines([
      line(PRODUCT_1, null, '1000', '5000'),
      line(PRODUCT_1, null, '2500', '12500'),
      line(PRODUCT_1, 'v-1', '1000', '6000'),
      line(PRODUCT_2, null, '500', '900'),
      line(null, null, '1000', '700'),
    ]);
    expect(lines).toEqual([
      {
        productId: PRODUCT_1,
        variantId: null,
        label: `item ${PRODUCT_1}`,
        unit: 'pcs',
        quantityScaled: 3_500n,
        revenue: 17_500n,
      },
      expect.objectContaining({ productId: PRODUCT_1, variantId: 'v-1', quantityScaled: 1_000n }),
      expect.objectContaining({ productId: PRODUCT_2, revenue: 900n }),
    ]);
  });
});

describe('invoiceContribution', () => {
  it('adds an invoice to daily, product, customer and platform measures', () => {
    const c = invoiceContribution(anInvoice({ discount: 5_000n }), 1);
    expect(c.daily).toMatchObject({ organizationId: ORG_A, branchId: BRANCH_1, day: '2026-10-20' });
    expect(c.daily.measures).toMatchObject({
      invoiceCount: 1,
      subtotal: 100_000n,
      discount: 5_000n,
      tax: 18_000n,
      total: 118_000n,
    });
    expect(c.products).toEqual([
      expect.objectContaining({ quantityScaled: 2_000n, revenue: 118_000n }),
    ]);
    expect(c.customer).toMatchObject({
      customerId: CUSTOMER_1,
      revenue: 118_000n,
      invoiceCount: 1,
    });
    expect(c.platform).toEqual({ day: '2026-10-20', currency: 'INR', invoices: 1, gmv: 118_000n });
  });

  it('reverses exactly with the opposite sign', () => {
    const plus = invoiceContribution(anInvoice(), 1);
    const minus = invoiceContribution(anInvoice(), -1);
    expect(addMeasures(plus.daily.measures, minus.daily.measures)).toEqual({
      ...emptyMeasures(),
      collectedByMethod: {},
    });
    expect(minus.products[0]?.revenue).toBe(-118_000n);
    expect(minus.customer?.invoiceCount).toBe(-1);
    expect(minus.platform.invoices).toBe(-1);
  });

  it('has no customer part for walk-in sales', () => {
    expect(invoiceContribution(anInvoice({ customerId: null }), 1).customer).toBeNull();
  });
});

describe('invoice facts', () => {
  it('count only while issued and not voided', () => {
    const stub = invoiceStub(ORG_A, 'inv');
    expect(isCounted(stub)).toBe(false);
    expect(isCounted({ ...stub, issue: anInvoice() })).toBe(true);
    expect(isCounted({ ...stub, issue: anInvoice(), voided: true })).toBe(false);
  });

  it('owe the total minus settlements, never below zero', () => {
    const issued = { ...invoiceStub(ORG_A, 'inv'), issue: anInvoice(), settled: 18_000n };
    expect(outstandingOf(issued)).toBe(100_000n);
    expect(outstandingOf({ ...issued, settled: 200_000n })).toBe(0n);
    expect(outstandingOf({ ...issued, voided: true })).toBe(0n);
    expect(outstandingOf(invoiceStub(ORG_A, 'inv'))).toBe(0n);
  });
});

describe('sales adjustments', () => {
  it('turn payments into collections per method', () => {
    expect(adjustmentMeasures(aPayment())).toMatchObject({
      collected: 50_000n,
      collectedByMethod: { upi: 50_000n },
    });
    expect(adjustmentMeasures(aPayment({ method: null }), -1).collectedByMethod).toEqual({
      other: -50_000n,
    });
  });

  it('turn credit notes and refunds into their own measures', () => {
    const credit = adjustmentMeasures(
      aPayment({ kind: 'credit_note', amount: 11_800n, taxable: 10_000n }),
    );
    expect(credit).toMatchObject({
      creditNotes: 11_800n,
      creditNotesTaxable: 10_000n,
      collected: 0n,
    });
    expect(adjustmentMeasures(aPayment({ kind: 'refund', amount: 700n })).refunds).toBe(700n);
  });

  it('settle invoices with payments and credit notes only', () => {
    expect(settlesInvoice(aPayment())).toBe(true);
    expect(settlesInvoice(aPayment({ kind: 'credit_note' }))).toBe(true);
    expect(settlesInvoice(aPayment({ kind: 'refund' }))).toBe(false);
    expect(settlesInvoice(aPayment({ documentType: 'order' }))).toBe(false);
  });
});

describe('measures', () => {
  it('derive net sales and net taxable sales', () => {
    const m = {
      ...emptyMeasures(),
      subtotal: 100_000n,
      discount: 4_000n,
      total: 113_280n,
      creditNotes: 11_800n,
      creditNotesTaxable: 10_000n,
    };
    expect(netSales(m)).toBe(101_480n);
    expect(netTaxableSales(m)).toBe(86_000n);
  });

  it('merge collections per method', () => {
    const a = { ...emptyMeasures(), collectedByMethod: { cash: 100n } };
    const b = { ...emptyMeasures(), collectedByMethod: { cash: 50n, upi: 10n } };
    expect(addMeasures(a, b).collectedByMethod).toEqual({ cash: 150n, upi: 10n });
    expect(addMeasures(a, b, -1).collectedByMethod).toEqual({ cash: 50n, upi: -10n });
  });
});

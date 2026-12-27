import { describe, expect, it } from 'vitest';
import { DAY_MS, VERIFIED_PURCHASE_WINDOW_DAYS } from './types';
import { checkPurchase, purchaseWindowEnd, type ReviewerInvoice } from './verified-purchase';
import { FIXTURE } from './testing/fixtures';

const now = new Date('2026-06-30T12:00:00.000Z');
const daysAgo = (days: number): Date => new Date(now.getTime() - days * DAY_MS);

function invoice(overrides: Partial<ReviewerInvoice> = {}): ReviewerInvoice {
  return {
    invoiceId: FIXTURE.invoice,
    organizationId: FIXTURE.orgA,
    customerId: FIXTURE.customer,
    status: 'paid',
    isProforma: false,
    issuedAt: daysAgo(10),
    productIds: [FIXTURE.productA],
    ...overrides,
  };
}

const business = {
  subjectType: 'business',
  subjectId: FIXTURE.orgA,
  organizationId: FIXTURE.orgA,
} as const;
const product = {
  subjectType: 'product',
  subjectId: FIXTURE.productA,
  organizationId: FIXTURE.orgA,
} as const;

describe('checkPurchase', () => {
  it("verifies the reviewer's recent invoice from the business", () => {
    expect(checkPurchase(invoice(), business, now)).toEqual({
      eligible: true,
      purchase: { invoiceId: FIXTURE.invoice, customerId: FIXTURE.customer, issuedAt: daysAgo(10) },
    });
  });

  it.each(['issued', 'partially_paid', 'paid', 'overdue'])('accepts a %s invoice', (status) => {
    expect(checkPurchase(invoice({ status }), business, now).eligible).toBe(true);
  });

  it.each(['draft', 'void'])('refuses a %s invoice as not issued', (status) => {
    expect(checkPurchase(invoice({ status }), business, now)).toEqual({
      eligible: false,
      reason: 'not_issued',
    });
  });

  it('refuses proforma, undated and future-dated invoices', () => {
    for (const bad of [
      invoice({ isProforma: true }),
      invoice({ issuedAt: null }),
      invoice({ issuedAt: new Date(now.getTime() + 60_000) }),
    ]) {
      expect(checkPurchase(bad, business, now)).toEqual({ eligible: false, reason: 'not_issued' });
    }
  });

  it("treats a missing invoice or another business's as not found", () => {
    expect(checkPurchase(null, business, now)).toEqual({ eligible: false, reason: 'not_found' });
    expect(checkPurchase(invoice({ organizationId: FIXTURE.orgB }), business, now)).toEqual({
      eligible: false,
      reason: 'not_found',
    });
  });

  it('accepts an invoice up to exactly 90 days old and refuses it a millisecond later', () => {
    const issuedAt = daysAgo(VERIFIED_PURCHASE_WINDOW_DAYS);
    expect(purchaseWindowEnd(issuedAt)).toEqual(now);
    expect(checkPurchase(invoice({ issuedAt }), business, now).eligible).toBe(true);
    const older = new Date(issuedAt.getTime() - 1);
    expect(checkPurchase(invoice({ issuedAt: older }), business, now)).toEqual({
      eligible: false,
      reason: 'too_old',
    });
  });

  it('requires the product on the invoice for a product review', () => {
    expect(checkPurchase(invoice(), product, now).eligible).toBe(true);
    expect(
      checkPurchase(invoice({ productIds: [FIXTURE.productA.toUpperCase()] }), product, now)
        .eligible,
    ).toBe(true);
    expect(checkPurchase(invoice({ productIds: [FIXTURE.productB] }), product, now)).toEqual({
      eligible: false,
      reason: 'product_not_on_invoice',
    });
    expect(checkPurchase(invoice({ productIds: [] }), business, now).eligible).toBe(true);
    // a source that cannot see the lines leaves the product rule to reviews_post
    expect(checkPurchase(invoice({ productIds: null }), product, now).eligible).toBe(true);
  });
});

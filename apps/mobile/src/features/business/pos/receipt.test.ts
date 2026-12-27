import { type InvoiceDto } from '../data/gateways/sales';
import { buildReceiptText, type ReceiptLabels } from './receipt';

const inr = (amount: string) => ({ amount, currency: 'INR' });

const invoice: InvoiceDto = {
  id: 'inv-1',
  number: 'INV/2026-27/0042',
  status: 'paid',
  issuedAt: '2026-10-26T05:12:00.000Z',
  branchId: 'branch-1',
  customerId: null,
  customerName: 'Asha Verma',
  customerPhone: null,
  lines: [
    {
      lineNo: 1,
      description: 'Masala tea 250 g',
      quantity: '2.000',
      unit: 'pcs',
      unitPrice: inr('10000'),
      discount: inr('0'),
      taxable: inr('20000'),
      tax: inr('3600'),
      total: inr('23600'),
    },
  ],
  subtotal: inr('20000'),
  discountTotal: inr('0'),
  taxableTotal: inr('20000'),
  taxTotal: inr('3600'),
  roundOff: inr('0'),
  grandTotal: inr('23600'),
  paid: inr('23600'),
  outstanding: inr('0'),
  change: inr('26400'),
  breakup: [
    { taxType: 'CGST', ratePercent: '9', taxable: inr('20000'), tax: inr('1800') },
    { taxType: 'SGST', ratePercent: '9', taxable: inr('20000'), tax: inr('1800') },
  ],
  payments: [{ method: 'cash', amount: inr('23600'), reference: null }],
  amountInWords: 'Rupees Two Hundred Thirty-Six Only',
  qrPayload: null,
  shareUrl: 'https://pravah.in/q/abc.def',
  upiIntent: null,
};

const labels: ReceiptLabels = {
  invoice: 'Invoice',
  subtotal: 'Subtotal',
  discounts: 'Discounts',
  roundOff: 'Round off',
  total: 'Total',
  paid: 'Paid',
  change: 'Change',
  outstanding: 'Balance due',
  view: 'View invoice',
  thanks: 'Thank you!',
  methods: { cash: 'Cash', upi: 'UPI', card: 'Card' },
};

describe('buildReceiptText', () => {
  it('prints the issued figures with Indian formatting in the business timezone', () => {
    const text = buildReceiptText(invoice, {
      businessName: 'Chai Point',
      branchName: 'MG Road',
      locale: 'en-IN',
      timezone: 'Asia/Kolkata',
      labels,
    });

    expect(text.split('\n')).toEqual(
      expect.arrayContaining([
        'Chai Point · MG Road',
        'Invoice INV/2026-27/0042',
        'Asha Verma',
        'Masala tea 250 g',
        '  2 pcs × ₹100.00 = ₹236.00',
        'Subtotal: ₹200.00',
        'CGST 9%: ₹18.00',
        'SGST 9%: ₹18.00',
        'Total: ₹236.00',
        'Paid (Cash): ₹236.00',
        'Change: ₹264.00',
        'View invoice: https://pravah.in/q/abc.def',
        'Thank you!',
      ]),
    );
    expect(text).toContain('10:42');
    expect(text).not.toContain('Discounts');
    expect(text).not.toContain('Round off');
    expect(text).not.toContain('Balance due');
  });

  it('shows a balance due on a part-paid bill', () => {
    const text = buildReceiptText(
      { ...invoice, outstanding: inr('3600'), change: inr('0'), shareUrl: null },
      {
        businessName: 'Chai Point',
        branchName: null,
        locale: 'en-IN',
        timezone: 'Asia/Kolkata',
        labels,
      },
    );

    expect(text).toContain('Balance due: ₹36.00');
    expect(text).not.toContain('Change');
    expect(text).not.toContain('View invoice');
  });
});

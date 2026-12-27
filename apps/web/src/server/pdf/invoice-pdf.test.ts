// @vitest-environment node
import { describe, expect, it } from 'vitest';
import en from '../../../messages/en-IN.json';
import {
  renderInvoicePdf,
  type InvoicePdfLabels,
  type InvoicePdfLine,
  type InvoicePdfModel,
} from './invoice-pdf';
import { parsePdf } from './pdf-test-utils';

const inr = (amount: string) => ({ amount, currency: 'INR' });
const t = en.common.pdf.invoice;
const labels: InvoicePdfLabels = {
  ...t,
  pageOf: (page, pages) =>
    t.pageOf.replace('{page}', String(page)).replace('{pages}', String(pages)),
};

const chai: InvoicePdfLine = {
  description: 'Masala chai (12 x 250 g)',
  hsnSac: '0902',
  quantity: '10 box',
  unitPrice: inr('1000000'),
  taxableValue: inr('10000000'),
  taxRate: '18%',
  taxAmount: inr('1800000'),
  total: inr('11800000'),
};

const model: InvoicePdfModel = {
  documentTitle: 'Tax invoice',
  number: 'INV/2026-27/0042',
  issueDate: '2026-10-26T06:30:00.000Z',
  dueDate: '2026-11-10T06:30:00.000Z',
  placeOfSupply: 'Maharashtra (27)',
  seller: {
    name: 'Chai Point Cafe',
    addressLines: ['12 MG Road', 'Pune 411001'],
    gstin: '27ABCDE1234F1Z5',
    phone: '+91 98765 43210',
    brandColor: '#1f786b',
  },
  buyer: {
    name: 'Asha Verma',
    addressLines: ['Koregaon Park, Pune'],
    gstin: null,
    email: 'asha@example.com',
  },
  lines: [chai],
  taxRows: [
    {
      hsnSac: '0902',
      taxableValue: inr('10000000'),
      cgst: inr('900000'),
      sgst: inr('900000'),
      igst: inr('0'),
      cess: inr('0'),
      totalTax: inr('1800000'),
    },
  ],
  totals: {
    subtotal: inr('10000000'),
    discount: inr('0'),
    taxableValue: inr('10000000'),
    cgst: inr('900000'),
    sgst: inr('900000'),
    igst: inr('0'),
    cess: inr('0'),
    roundOff: inr('0'),
    grandTotal: inr('11800000'),
    amountPaid: inr('5000000'),
    balanceDue: inr('6800000'),
  },
  qr: { payload: 'pravah:inv:v1:INV/2026-27/0042:sig', caption: 'Scan to claim rewards' },
  payment: { upiId: 'chaipoint@upi', bankName: 'State Bank of India', ifsc: 'SBIN0000001' },
  notes: 'Thank you for shopping local.',
  terms: ['Goods once sold will be exchanged within 7 days.'],
  footer: 'Chai Point Cafe · 27ABCDE1234F1Z5',
};

const generatedAt = new Date('2026-10-26T07:00:00.000Z');

describe('renderInvoicePdf', () => {
  it('renders an A4 tax invoice with identity, parties, GST breakup and totals', async () => {
    const pdf = await parsePdf(await renderInvoicePdf(model, { labels, generatedAt }));
    const [page] = pdf.document.getPages();
    expect(pdf.document.getPageCount()).toBe(1);
    expect(page?.getWidth()).toBeCloseTo(595.28, 1);
    expect(page?.getHeight()).toBeCloseTo(841.89, 1);
    expect(pdf.document.getTitle()).toBe('Tax invoice INV/2026-27/0042');
    expect(pdf.document.getCreator()).toBe('Pravah');
    for (const expected of [
      'TAX INVOICE',
      'Invoice no.: INV/2026-27/0042',
      'Date: 26 Oct 2026',
      'Place of supply: Maharashtra (27)',
      'Chai Point Cafe',
      'GSTIN: 27ABCDE1234F1Z5',
      'Asha Verma',
      'HSN/SAC: 0902',
      'GST SUMMARY',
      'Rs. 1,00,000.00',
      'Rs. 9,000.00',
      'Rs. 1,18,000.00',
      'Rs. 68,000.00',
      'Pay with UPI: chaipoint@upi',
      'Page 1 of 1',
    ]) {
      expect(pdf.text, expected).toContain(expected);
    }
  });

  it('writes the amount in words with Indian numbering', async () => {
    const pdf = await parsePdf(await renderInvoicePdf(model, { labels, generatedAt }));
    expect(pdf.text).toContain('Rupees One Lakh Eighteen Thousand Only');
  });

  it('is deterministic for the same model and options', async () => {
    const first = await renderInvoicePdf(model, { labels, generatedAt });
    const second = await renderInvoicePdf(model, { labels, generatedAt });
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
  });

  it('paginates long invoices and repeats the table header', async () => {
    const lines = Array.from({ length: 60 }, (_, index) => ({
      ...chai,
      description: `Item ${index + 1}`,
    }));
    const pdf = await parsePdf(
      await renderInvoicePdf({ ...model, lines }, { labels, generatedAt }),
    );
    expect(pdf.document.getPageCount()).toBeGreaterThan(1);
    expect(pdf.pages[1]).toContain('Taxable value');
    expect(pdf.text).toContain(`Page 2 of ${pdf.document.getPageCount()}`);
  });

  it('never fails on characters the standard fonts cannot draw', async () => {
    const pdf = await parsePdf(
      await renderInvoicePdf(
        { ...model, buyer: { ...model.buyer, name: 'आशा Verma' } },
        { labels, generatedAt },
      ),
    );
    expect(pdf.text).toContain('?');
    expect(pdf.text).toContain('Verma');
  });
});

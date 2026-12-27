// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parsePdf } from './pdf-test-utils';
import { renderReportPdf, type ReportPdfModel } from './report-pdf';

const options = {
  generatedLabel: 'Generated on 26 Oct 2026, 12:30 pm',
  pageOf: (page: number, pages: number) => `Page ${page} of ${pages}`,
  generatedAt: new Date('2026-10-26T07:00:00.000Z'),
};

const model: ReportPdfModel = {
  title: 'Sales by product',
  subtitle: '1 Oct 2026 – 26 Oct 2026 · All branches',
  organization: 'Chai Point Cafe · GSTIN 27ABCDE1234F1Z5',
  columns: [
    { key: 'product', label: 'Product', weight: 3, wrap: true },
    { key: 'quantity', label: 'Qty', align: 'right' },
    { key: 'revenue', label: 'Revenue', weight: 1.5, align: 'right' },
  ],
  rows: [
    { product: 'Masala chai', quantity: '120', revenue: '₹24,000.00' },
    { product: 'Samosa', quantity: '80', revenue: '₹1,600.00' },
  ],
  totals: { product: 'Total', quantity: '200', revenue: '₹25,600.00' },
  emptyText: 'No rows match these filters.',
};

describe('renderReportPdf', () => {
  it('renders the title block, rows and totals', async () => {
    const pdf = await parsePdf(await renderReportPdf(model, options));
    expect(pdf.document.getTitle()).toBe('Sales by product');
    for (const expected of [
      'Chai Point Cafe · GSTIN 27ABCDE1234F1Z5',
      'Sales by product',
      '1 Oct 2026 – 26 Oct 2026 · All branches',
      'Generated on 26 Oct 2026, 12:30 pm',
      'Product',
      'Masala chai',
      'Rs. 24,000.00',
      'Total',
      'Rs. 25,600.00',
      'Page 1 of 1',
    ]) {
      expect(pdf.text, expected).toContain(expected);
    }
  });

  it('says so when there are no rows', async () => {
    const pdf = await parsePdf(
      await renderReportPdf({ ...model, rows: [], totals: null }, options),
    );
    expect(pdf.text).toContain('No rows match these filters.');
  });

  it('supports landscape pages and spreads long reports over several pages', async () => {
    const rows = Array.from({ length: 120 }, (_, index) => ({
      product: `Product ${index + 1}`,
      quantity: String(index),
      revenue: '₹10.00',
    }));
    const pdf = await parsePdf(
      await renderReportPdf({ ...model, rows, orientation: 'landscape' }, options),
    );
    const [page] = pdf.document.getPages();
    expect(page?.getWidth()).toBeGreaterThan(page?.getHeight() ?? Infinity);
    expect(pdf.document.getPageCount()).toBeGreaterThan(1);
    expect(pdf.pages[1]).toContain('Revenue');
  });
});

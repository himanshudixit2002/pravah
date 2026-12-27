import { describe, expect, it } from 'vitest';
import { InvoiceFingerprint, MODULE_NAME, SalesErrors, createInMemorySales, createSalesModule } from './index';

describe('sales module', () => {
  it('exposes its name, errors, the fingerprint and both factories', () => {
    expect(MODULE_NAME).toBe('sales');
    expect(SalesErrors.InvoiceNotFound.code).toBe('SALES_INVOICE_NOT_FOUND');
    expect(InvoiceFingerprint.compute({ organizationId: 'o', invoiceNumber: 'INV/1', grandTotal: 1n, issueDate: '2026-04-01' })).toMatch(/^[0-9a-f]{64}$/);
    const sales = createInMemorySales();
    expect(Object.keys(sales.module.useCases)).toHaveLength(30);
    expect(Object.keys(sales.module.queries)).toHaveLength(24);
    expect(Object.keys(sales.module.jobs)).toHaveLength(5);
    expect(sales.module.handlers.map((h) => h.name)).toEqual([
      'sales.onPaymentCaptured',
      'sales.onPaymentRefunded',
      'sales.onOrderPlaced',
      'sales.onOrderDelivered',
      'sales.onCustomerMerged',
    ]);
    expect(Object.keys(createSalesModule(sales.deps).useCases)).toHaveLength(30);
  });
});

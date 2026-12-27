import { describe, expect, it } from 'vitest';
import { InvoiceFingerprint } from '../domain/fingerprint';
import { KIT, createSalesTestKit, type SalesTestKit } from '../infrastructure/test-kit';

const qty = (value: string, unit: 'pcs' | 'kg' = 'pcs') => ({ value, unit });

async function draft(kit: SalesTestKit, input: Record<string, unknown> = {}) {
  const created = await kit.module.useCases.createDraftInvoice.execute(
    {
      branchId: KIT.branch,
      customerId: KIT.customer,
      lines: [
        { variantId: KIT.laptop, quantity: qty('1') },
        { variantId: KIT.tea, quantity: qty('3') },
      ],
      ...input,
    },
    kit.ownerCtx,
  );
  if (!created.ok) throw new Error(created.error.toString());
  return created.value;
}

describe('draft invoices', () => {
  it('prices catalog lines through the tax module: CGST+SGST, MRP-inclusive tea, rupee round-off', async () => {
    const kit = createSalesTestKit();
    const invoice = await draft(kit);
    expect(invoice.status).toBe('draft');
    expect(invoice.number).toBeNull();
    const [laptop, tea] = invoice.lines;
    expect(laptop).toMatchObject({ description: 'Laptop', hsnSac: '84713010', taxableAmount: { amount: '5000000' }, taxAmount: { amount: '900000' } });
    // ₹60 inclusive at 5%: taxable 57.14, tax 2.86, total exactly the price.
    expect(tea).toMatchObject({ priceIncludesTax: true, taxableAmount: { amount: '5714' }, total: { amount: '6000' } });
    expect(invoice.totals.taxBreakup.map((b) => `${b.taxType}@${b.ratePercent}`)).toEqual(['CGST@2.5', 'CGST@9', 'SGST@2.5', 'SGST@9']);
    expect(invoice.totals.grandTotal).toEqual({ amount: '5906000', currency: 'INR' });
    expect(invoice.totals.amountInWords).toContain('Fifty Nine Thousand Sixty');
    expect(invoice.paymentTermsDays).toBe(30);
    expect(invoice.customer?.name).toBe('Asha Mehta');
  });

  it('charges IGST to an inter-state B2B buyer and applies line and bill discounts before tax', async () => {
    const kit = createSalesTestKit();
    const invoice = await draft(kit, {
      customerId: KIT.b2bCustomer,
      lines: [{ variantId: KIT.repair, quantity: qty('2'), discount: { kind: 'percent', basisPoints: 1000 } }],
      billDiscount: { kind: 'flat', amount: { amount: '10000', currency: 'INR' } },
    });
    expect(invoice.placeOfSupplyStateCode).toBe('29');
    expect(invoice.totals.isInterState).toBe(true);
    expect(invoice.lines[0]).toMatchObject({ gross: { amount: '100000' }, discountAmount: { amount: '20000' }, taxableAmount: { amount: '80000' } });
    expect(invoice.totals.taxBreakup).toEqual([
      { taxType: 'IGST', rateBasisPoints: '1800', ratePercent: '18', taxableAmount: { amount: '80000', currency: 'INR' }, taxAmount: { amount: '14400', currency: 'INR' } },
    ]);
    expect(invoice.totals.grandTotal.amount).toBe('94400');
  });

  it('keeps reverse-charge tax out of the amount payable', async () => {
    const kit = createSalesTestKit();
    const invoice = await draft(kit, { customerId: KIT.b2bCustomer, reverseCharge: true, lines: [{ variantId: KIT.repair, quantity: qty('1') }] });
    expect(invoice.totals.taxTotal.amount).toBe('9000');
    expect(invoice.totals.grandTotal.amount).toBe('50000');
  });

  it('updates drafts with optimistic concurrency and refuses bad input and foreign branches', async () => {
    const kit = createSalesTestKit();
    const invoice = await draft(kit);
    const update = kit.module.useCases.updateDraftInvoice;
    const lines = [{ description: 'Consulting', unitPrice: { amount: '100000', currency: 'INR' }, quantity: qty('1'), taxRateBasisPoints: 1800, hsnSac: '998311' }];
    const updated = await update.execute({ invoiceId: invoice.id, expectedVersion: 1, lines }, kit.ownerCtx);
    expect(updated.ok && updated.value).toMatchObject({ version: 2, totals: { grandTotal: { amount: '118000' } } });
    const stale = await update.execute({ invoiceId: invoice.id, expectedVersion: 1, lines }, kit.ownerCtx);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const unknown = await kit.module.useCases.createDraftInvoice.execute({ lines: [{ variantId: KIT.org, quantity: qty('1') }] }, kit.ownerCtx);
    expect(!unknown.ok && unknown.error.code).toBe('SALES_PRODUCT_NOT_FOUND');
    const badUnit = await kit.module.useCases.createDraftInvoice.execute({ lines: [{ variantId: KIT.tea, quantity: qty('1', 'kg') }] }, kit.ownerCtx);
    expect(!badUnit.ok && badUnit.error.code).toBe('SALES_LINE_INVALID');
    const empty = await kit.module.useCases.createDraftInvoice.execute({ lines: [] }, kit.ownerCtx);
    expect(!empty.ok && empty.error.code).toBe('VALIDATION_FAILED');
    const noCustomer = await kit.module.useCases.createDraftInvoice.execute({ customerId: KIT.otherOrg, lines }, kit.ownerCtx);
    expect(!noCustomer.ok && noCustomer.error.code).toBe('SALES_CUSTOMER_NOT_FOUND');
    const elsewhere = await kit.module.useCases.createDraftInvoice.execute({ branchId: KIT.otherBranch, lines }, kit.cashierCtx);
    expect(!elsewhere.ok && elsewhere.error.code).toBe('FORBIDDEN');
    const viewer = kit.member(['invoice.view']);
    const denied = await kit.module.useCases.createDraftInvoice.execute({ lines }, viewer);
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
  });
});

describe('issuing invoices', () => {
  it('numbers gaplessly, fingerprints, issues stock, publishes InvoiceIssued and caches the QR signature', async () => {
    const kit = createSalesTestKit();
    const first = await draft(kit);
    const issued = await kit.module.useCases.issueInvoice.execute({ invoiceId: first.id, idempotencyKey: 'issue-0001' }, kit.ownerCtx);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    expect(issued.value).toMatchObject({ status: 'issued', number: 'INV/2026-27/0001', fiscalYear: '2026-27', issueDate: '2026-04-10', version: 2 });
    expect(issued.value.dueAt).toBe('2026-05-10T05:30:00.000Z');
    expect(issued.value.fingerprint).toBe(
      InvoiceFingerprint.compute({ organizationId: KIT.org, invoiceNumber: 'INV/2026-27/0001', grandTotal: 5906000n, issueDate: '2026-04-10' }),
    );
    expect(kit.stock.calls).toHaveLength(1);
    expect(kit.stock.calls[0]?.lines?.map((l) => l.variantId)).toEqual([KIT.laptop, KIT.tea]);
    const event = kit.bus.ofName('InvoiceIssued')[0];
    expect(event?.payload).toMatchObject({ invoiceNumber: 'INV/2026-27/0001', grandTotal: { amount: '5906000' }, customerId: KIT.customer, branchId: KIT.branch });
    expect(event?.payload.lines).toHaveLength(2);
    const replay = await kit.module.useCases.issueInvoice.execute({ invoiceId: first.id, idempotencyKey: 'issue-0001' }, kit.ownerCtx);
    expect(replay.ok && replay.value.number).toBe('INV/2026-27/0001');
    expect(kit.bus.ofName('InvoiceIssued')).toHaveLength(1);
    const second = await draft(kit);
    const reused = await kit.module.useCases.issueInvoice.execute({ invoiceId: second.id, idempotencyKey: 'issue-0001' }, kit.ownerCtx);
    expect(!reused.ok && reused.error.code).toBe('SALES_IDEMPOTENCY_KEY_REUSED');
    const twice = await kit.module.useCases.issueInvoice.execute({ invoiceId: first.id, idempotencyKey: 'issue-other' }, kit.ownerCtx);
    expect(!twice.ok && twice.error.code).toBe('SALES_INVOICE_NOT_DRAFT');
    const next = await kit.module.useCases.issueInvoice.execute({ invoiceId: second.id, idempotencyKey: 'issue-0002' }, kit.ownerCtx);
    expect(next.ok && next.value.number).toBe('INV/2026-27/0002');
    const stored = kit.store.invoices.get(first.id);
    expect(stored?.qrSignature).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never consumes a number when inventory refuses the stock, and respects the plan limit', async () => {
    const kit = createSalesTestKit();
    kit.stock.markShort(KIT.laptop);
    const refused = await draft(kit);
    const failed = await kit.module.useCases.issueInvoice.execute({ invoiceId: refused.id, idempotencyKey: 'issue-short' }, kit.ownerCtx);
    expect(!failed.ok && failed.error.code).toBe('INSUFFICIENT_STOCK');
    const ok = await draft(kit, { lines: [{ variantId: KIT.tea, quantity: qty('1') }] });
    const issued = await kit.module.useCases.issueInvoice.execute({ invoiceId: ok.id, idempotencyKey: 'issue-tea' }, kit.ownerCtx);
    expect(issued.ok && issued.value.number).toBe('INV/2026-27/0001');
    kit.entitlements.setLimit('invoices_per_month', 100, 100);
    const limited = await kit.module.useCases.issueInvoice.execute({ invoiceId: refused.id, idempotencyKey: 'issue-limit' }, kit.ownerCtx);
    expect(!limited.ok && limited.error.code).toBe('LIMIT_EXCEEDED');
    const replayAtLimit = await kit.module.useCases.issueInvoice.execute({ invoiceId: ok.id, idempotencyKey: 'issue-tea' }, kit.ownerCtx);
    expect(replayAtLimit.ok).toBe(true);
    const proforma = await kit.module.useCases.createProforma.execute({ lines: [{ variantId: KIT.tea, quantity: qty('1') }] }, kit.ownerCtx);
    if (!proforma.ok) throw new Error('setup');
    expect(proforma.value).toMatchObject({ isProforma: true, number: 'PI/2026-27/0001', status: 'draft' });
    kit.entitlements.setLimit('invoices_per_month', null);
    const notIssuable = await kit.module.useCases.issueInvoice.execute({ invoiceId: proforma.value.id, idempotencyKey: 'issue-pi' }, kit.ownerCtx);
    expect(!notIssuable.ok && notIssuable.error.code).toBe('SALES_PROFORMA_NOT_ISSUABLE');
  });
});

import { asId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type InvoiceRepository, type PaymentRecordRepository, type WriteMeta } from '../../domain/ports';
import { FIXTURE_NOW, FIXTURE_ORG, aDraftInvoice, inr } from '../../domain/testing/fixtures';

export interface InvoiceStoreFixture {
  readonly invoices: InvoiceRepository;
  readonly payments: PaymentRecordRepository;
}

const meta: WriteMeta = { actorId: null, correlationId: 'contract', now: FIXTURE_NOW };

/**
 * Any invoice + payment store: drafts round-trip with optimistic concurrency, issue numbers once
 * and replays by key, payments settle and replay, void keeps the row.
 */
export function invoiceRepositoryContract(factory: () => InvoiceStoreFixture | Promise<InvoiceStoreFixture>): void {
  it('saves drafts, refuses stale versions and never loses a draft', async () => {
    const { invoices } = await factory();
    const draft = aDraftInvoice();
    const saved = await invoices.saveDraft(draft, null, meta);
    expect(saved.ok && saved.value.version).toBe(1);
    const dup = await invoices.saveDraft(draft, null, meta);
    expect(dup.ok).toBe(false);
    const updated = await invoices.saveDraft(draft, 1, meta);
    expect(updated.ok && updated.value.version).toBe(2);
    const stale = await invoices.saveDraft(draft, 1, meta);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const found = await invoices.findById(FIXTURE_ORG, draft.id);
    expect(found.ok && found.value?.grandTotal).toEqual(inr(11_800));
    const other = await invoices.findById(asId('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), draft.id);
    expect(other.ok && other.value).toBeNull();
  });

  it('issues once with a number, replays by key and refuses a reused key', async () => {
    const { invoices } = await factory();
    const draft = aDraftInvoice();
    await invoices.saveDraft(draft, null, meta);
    const issued = await invoices.issue({ organizationId: FIXTURE_ORG, invoiceId: draft.id, idempotencyKey: 'contract-issue' }, meta);
    expect(issued.ok && issued.value.replayed).toBe(false);
    const number = issued.ok ? issued.value.invoice.snapshot().number : null;
    expect(number).toMatch(/^INV\/\d{4}-\d{2}\/\d{4}$/);
    const replay = await invoices.issue({ organizationId: FIXTURE_ORG, invoiceId: draft.id, idempotencyKey: 'contract-issue' }, meta);
    expect(replay.ok && replay.value).toMatchObject({ replayed: true });
    expect(replay.ok && replay.value.invoice.snapshot().number).toBe(number);
    const second = aDraftInvoice({ id: '11111111-1111-4111-8111-111111111112' });
    await invoices.saveDraft(second, null, meta);
    const reused = await invoices.issue({ organizationId: FIXTURE_ORG, invoiceId: second.id, idempotencyKey: 'contract-issue' }, meta);
    expect(!reused.ok && reused.error.code).toBe('SALES_IDEMPOTENCY_KEY_REUSED');
  });

  it('settles payments, replays them and voids only untouched invoices', async () => {
    const { invoices, payments } = await factory();
    const draft = aDraftInvoice();
    await invoices.saveDraft(draft, null, meta);
    await invoices.issue({ organizationId: FIXTURE_ORG, invoiceId: draft.id, idempotencyKey: 'contract-pay' }, meta);
    const command = {
      id: asId<'PaymentRecordId'>('cccccccc-0000-4000-8000-0000000000a1'),
      organizationId: FIXTURE_ORG,
      invoiceId: draft.id,
      method: 'cash' as const,
      amount: inr(1_800),
      reference: null,
      bankAccountId: null,
      receivedAt: FIXTURE_NOW,
      gatewayPaymentId: null,
      idempotencyKey: 'contract-payment',
      notes: null,
    };
    const paid = await payments.record(command, meta);
    expect(paid.ok && paid.value.invoice.status).toBe('partially_paid');
    const replay = await payments.record(command, meta);
    expect(replay.ok && replay.value.replayed).toBe(true);
    const voided = await invoices.void({ organizationId: FIXTURE_ORG, invoiceId: draft.id, reason: 'Duplicate', expectedVersion: 3 }, meta);
    expect(!voided.ok && voided.error.code).toBe('SALES_INVOICE_HAS_PAYMENTS');
  });
}

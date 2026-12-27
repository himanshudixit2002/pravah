import { defineHandler, type EventHandler } from '@pravah/events';
import { Money, asId, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type Invoice } from '../../domain/invoice';
import { type WriteMeta } from '../../domain/ports';
import { type SalesDeps } from '../deps';
import { workerMeta } from '../support';

type Deps = Pick<SalesDeps, 'invoices' | 'payments' | 'pendingOrders' | 'ids' | 'clock' | 'logger'>;

/**
 * A customer paid a business through the gateway (webhooks are the source of truth). For an
 * invoice the payment is recorded (idempotent by gateway payment id); anything captured beyond
 * what is due becomes an advance of the customer. For a storefront order the payment is kept with
 * the order and applied when its invoice exists. Platform billing is not sales' business.
 */
export function paymentCapturedHandler(deps: Deps): EventHandler<'PaymentCaptured'> {
  return defineHandler({
    name: 'sales.onPaymentCaptured',
    event: 'PaymentCaptured',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      if (p.flow !== 'business_collection') return ok();
      const org = asId<'OrganizationId'>(p.organizationId);
      const meta = workerMeta(deps.clock, event.correlationId);
      const amount = Money.fromJSON(p.amount);
      const capturedAt = new Date(p.capturedAt);
      if (p.referenceType === 'order') {
        const pending = await deps.pendingOrders.addPayment(org, p.referenceId, {
          paymentId: p.paymentId,
          amount,
          method: p.method,
          capturedAt,
        });
        if (!pending.ok) return pending;
        if (pending.value?.invoiceId == null) return ok();
        return applyToInvoice(deps, org, pending.value.invoiceId, p.paymentId, amount, p.method, capturedAt, meta);
      }
      if (p.referenceType !== 'invoice') return ok();
      return applyToInvoice(deps, org, p.referenceId, p.paymentId, amount, p.method, capturedAt, meta);
    },
  });
}

async function applyToInvoice(
  deps: Deps,
  org: OrganizationId,
  invoiceId: string,
  gatewayPaymentId: string,
  amount: Money,
  method: Parameters<Deps['payments']['record']>[0]['method'],
  receivedAt: Date,
  meta: WriteMeta,
): AsyncResult<void> {
  const found = await deps.invoices.findById(org, asId(invoiceId));
  if (!found.ok) return found;
  const invoice: Invoice | null = found.value;
  if (invoice === null) {
    deps.logger.warn('sales.payment_captured.unknown_invoice', { invoiceId, gatewayPaymentId });
    return ok();
  }
  const due = invoice.isCollectible() ? invoice.outstanding() : Money.zero(amount.currency);
  const applied = amount.greaterThan(due) ? due : amount;
  if (applied.isPositive()) {
    const recorded = await deps.payments.record(
      {
        id: asId<'PaymentRecordId'>(deps.ids.next()),
        organizationId: org,
        invoiceId: invoice.id,
        method,
        amount: applied,
        reference: gatewayPaymentId,
        bankAccountId: null,
        receivedAt,
        gatewayPaymentId,
        idempotencyKey: null,
        notes: null,
      },
      meta,
    );
    if (!recorded.ok) return recorded;
    if (recorded.value.replayed) return ok();
  }
  const excess = amount.subtract(applied);
  const customerId = invoice.snapshot().customerId;
  if (!excess.isPositive()) return ok();
  if (customerId === null) {
    deps.logger.warn('sales.payment_captured.excess_without_customer', { invoiceId, excess: excess.toJSON() });
    return ok();
  }
  const advance = await deps.payments.recordAdvance(
    {
      id: asId<'PaymentRecordId'>(deps.ids.next()),
      organizationId: org,
      customerId,
      branchId: invoice.snapshot().branchId,
      method,
      amount: excess,
      reference: gatewayPaymentId,
      bankAccountId: null,
      receivedAt,
      idempotencyKey: `gateway-excess:${gatewayPaymentId}`,
      notes: `Paid beyond invoice ${invoice.snapshot().number ?? invoice.id}`,
    },
    meta,
  );
  return advance.ok ? ok() : advance;
}

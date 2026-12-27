import { err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { PaymentErrors } from '../../domain/errors';
import { type InvoiceId, type PaymentId, type PaymentLinkId } from '../../domain/ids';
import { type Payment } from '../../domain/payment';
import { type PaymentLink } from '../../domain/payment-link';
import {
  type CommandMeta,
  type NewPaymentLink,
  type PaymentLinkRepository,
} from '../../domain/ports';
import { type InMemoryPaymentsStore } from './store';

/** In-memory `payment_links` (`payments_create_link`, `payments_cancel_link` semantics). */
export class InMemoryPaymentLinkRepository implements PaymentLinkRepository {
  constructor(private readonly store: InMemoryPaymentsStore) {}

  create(
    command: CommandMeta & { readonly link: NewPaymentLink; readonly payment: Payment },
  ): AsyncResult<{
    readonly link: PaymentLink;
    readonly payment: Payment;
    readonly created: boolean;
  }> {
    const p = command.payment.props;
    const existing = this.store.findByKey(p.organizationId, p.idempotencyKey);
    if (existing) {
      const link = this.store.linkOfPayment(existing.id);
      return Promise.resolve(
        link
          ? ok({ link, payment: existing, created: false })
          : err(PaymentErrors.IdempotencyKeyReused({ paymentId: existing.id })),
      );
    }
    const link: PaymentLink = {
      id: command.link.id,
      organizationId: p.organizationId,
      invoiceId: command.link.invoiceId,
      paymentId: p.id,
      provider: p.provider,
      gatewayLinkId: command.link.gatewayLinkId,
      shortUrl: command.link.shortUrl,
      amount: p.amount,
      status: 'created',
      expiresAt: command.link.expiresAt,
      paidAt: null,
      cancelledAt: null,
      createdAt: p.createdAt,
    };
    this.store.payments.set(p.id, command.payment);
    this.store.links.set(link.id, link);
    return Promise.resolve(ok({ link, payment: command.payment, created: true }));
  }

  findById(id: PaymentLinkId): AsyncResult<PaymentLink | null> {
    return Promise.resolve(ok(this.store.links.get(id) ?? null));
  }

  findByPayment(paymentId: PaymentId): AsyncResult<PaymentLink | null> {
    return Promise.resolve(ok(this.store.linkOfPayment(paymentId) ?? null));
  }

  listByInvoice(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<readonly PaymentLink[]> {
    const rows = [...this.store.links.values()]
      .filter((l) => l.organizationId === organizationId && l.invoiceId === invoiceId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
    return Promise.resolve(ok(rows));
  }

  cancel(command: CommandMeta & { readonly linkId: PaymentLinkId }): AsyncResult<PaymentLink> {
    const link = this.store.links.get(command.linkId);
    if (!link) return Promise.resolve(err(PaymentErrors.LinkNotFound({ linkId: command.linkId })));
    if (link.status !== 'created') {
      return Promise.resolve(
        err(PaymentErrors.LinkNotActive({ linkId: link.id, status: link.status })),
      );
    }
    const now = this.store.clock.now();
    const cancelled: PaymentLink = { ...link, status: 'cancelled', cancelledAt: now };
    this.store.links.set(link.id, cancelled);
    const payment = this.store.payments.get(link.paymentId);
    if (payment) this.store.payments.set(payment.id, payment.cancel(now).payment);
    return Promise.resolve(ok(cancelled));
  }
}

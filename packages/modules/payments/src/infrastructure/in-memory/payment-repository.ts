import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import { PaymentErrors } from '../../domain/errors';
import { type PaymentId } from '../../domain/ids';
import { type Payment } from '../../domain/payment';
import {
  type CommandMeta,
  type PaymentListQuery,
  type PaymentRepository,
  type PaymentWriteResult,
} from '../../domain/ports';
import { type RefundRequest, type RefundSettlement } from '../../domain/refunds';
import { pageNewestFirst } from '../keyset';
import { type InMemoryPaymentsStore } from './store';

const byCreation = (p: Payment) => ({ at: p.props.createdAt, id: p.id });

/** In-memory `payments` + `payment_refunds`; events go to the store's publisher with the write. */
export class InMemoryPaymentRepository implements PaymentRepository {
  constructor(private readonly store: InMemoryPaymentsStore) {}

  findById(id: PaymentId): AsyncResult<Payment | null> {
    return Promise.resolve(ok(this.store.payments.get(id) ?? null));
  }

  findByIdempotencyKey(organizationId: OrganizationId, key: string): AsyncResult<Payment | null> {
    return Promise.resolve(ok(this.store.findByKey(organizationId, key) ?? null));
  }

  list(query: PaymentListQuery): AsyncResult<Page<Payment>> {
    const rows = [...this.store.payments.values()].filter((payment) => {
      const p = payment.props;
      return (
        p.organizationId === query.organizationId &&
        (query.status === undefined || p.status === query.status) &&
        (query.flow === undefined || p.flow === query.flow) &&
        (query.referenceType === undefined || p.referenceType === query.referenceType) &&
        (query.referenceId === undefined || p.referenceId === query.referenceId) &&
        (query.customerId === undefined || p.customerId === query.customerId)
      );
    });
    return Promise.resolve(ok(pageNewestFirst(rows, query.page, byCreation)));
  }

  listForCustomer(userId: UserId, page: PageRequest): AsyncResult<Page<Payment>> {
    const rows = [...this.store.payments.values()].filter(
      (p) =>
        p.props.customerId !== null && this.store.customerUsers.get(p.props.customerId) === userId,
    );
    return Promise.resolve(ok(pageNewestFirst(rows, page, byCreation)));
  }

  create(
    command: CommandMeta & { readonly payment: Payment; readonly onBehalfOfCustomer: boolean },
  ): AsyncResult<{ readonly payment: Payment; readonly created: boolean }> {
    const p = command.payment.props;
    const existing = this.store.findByKey(p.organizationId, p.idempotencyKey);
    if (existing) return Promise.resolve(ok({ payment: existing, created: false }));
    if (this.store.payments.has(p.id))
      return Promise.resolve(err(CommonErrors.Conflict({ paymentId: p.id })));
    this.store.payments.set(p.id, command.payment);
    return Promise.resolve(ok({ payment: command.payment, created: true }));
  }

  reserveRefund(
    command: CommandMeta & { readonly paymentId: PaymentId; readonly request: RefundRequest },
  ): AsyncResult<PaymentWriteResult> {
    return this.write(command.paymentId, command, (payment) =>
      payment.requestRefund(command.request),
    );
  }

  settleRefund(
    command: CommandMeta & { readonly paymentId: PaymentId; readonly settlement: RefundSettlement },
  ): AsyncResult<PaymentWriteResult> {
    return this.write(command.paymentId, command, (payment) =>
      payment.settleRefund(command.settlement),
    );
  }

  reassignCustomers(
    command: CommandMeta & {
      readonly organizationId: OrganizationId;
      readonly survivor: CustomerId;
      readonly losers: readonly CustomerId[];
    },
  ): AsyncResult<number> {
    let moved = 0;
    for (const payment of this.store.payments.values()) {
      if (payment.props.organizationId !== command.organizationId) continue;
      const next = payment.reassignCustomer(command.survivor, command.losers);
      if (next !== payment) {
        this.store.payments.set(payment.id, next);
        moved += 1;
      }
    }
    return Promise.resolve(ok(moved));
  }

  private async write(
    paymentId: PaymentId,
    meta: CommandMeta,
    change: (payment: Payment) => ReturnType<Payment['requestRefund']>,
  ): AsyncResult<PaymentWriteResult> {
    const payment = this.store.payments.get(paymentId);
    if (!payment) return err(PaymentErrors.PaymentNotFound({ paymentId }));
    const result = change(payment);
    if (!result.ok) return result;
    const step = result.value;
    if (step.changed) this.store.payments.set(paymentId, step.payment);
    await this.store.publish(step.events, {
      organizationId: payment.props.organizationId,
      actorId: meta.actorId,
      correlationId: meta.correlationId,
    });
    return ok({ payment: step.payment, refund: step.refund, changed: step.changed });
  }
}

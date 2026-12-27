import {
  ok,
  pageFromRows,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import { z } from 'zod';
import { type PaymentId } from '../../domain/ids';
import { type Payment } from '../../domain/payment';
import {
  type CommandMeta,
  type PaymentListQuery,
  type PaymentRepository,
  type PaymentWriteResult,
} from '../../domain/ports';
import { type RefundRequest, type RefundSettlement } from '../../domain/refunds';
import { decodeKeyset, encodeKeyset } from '../keyset';
import { callRpc, type PaymentsDb } from './client';
import {
  CreatedPaymentSchema,
  PaymentListSchema,
  PaymentRowSchema,
  RefundWriteSchema,
  toPayment,
} from './rows-payments';

const NullablePayment = PaymentRowSchema.nullable();

function keysetArgs(page: PageRequest): Record<string, unknown> {
  const cursor = decodeKeyset(page.cursor);
  return {
    p_before_at: cursor?.at ?? null,
    p_before_id: cursor?.id ?? null,
    p_limit: page.limit + 1,
  };
}

function toPage(rows: z.infer<typeof PaymentListSchema>, limit: number): Page<Payment> {
  return pageFromRows(rows.map(toPayment), limit, (p) => encodeKeyset(p.props.createdAt, p.id));
}

function writeResult(value: z.infer<typeof RefundWriteSchema>): PaymentWriteResult {
  const payment = toPayment(value.payment);
  return {
    payment,
    refund: payment.props.refunds.find((r) => r.id === value.refundId) ?? null,
    changed: value.changed,
  };
}

/**
 * `payments` + `payment_refunds` over Postgres. Reads are invoker functions under RLS; writes are the
 * `payments_*` functions that append the events. A customer's checkout order goes through the service
 * client after the use case proved the customer owns the invoice (ADR-0074 pattern).
 */
export class SupabasePaymentRepository implements PaymentRepository {
  constructor(
    private readonly db: PaymentsDb,
    private readonly serviceDb: PaymentsDb,
  ) {}

  async findById(id: PaymentId): AsyncResult<Payment | null> {
    const row = await callRpc(this.db, 'payments_get', { p_id: id }, NullablePayment);
    return row.ok ? ok(row.value === null ? null : toPayment(row.value)) : row;
  }

  async findByIdempotencyKey(
    organizationId: OrganizationId,
    key: string,
  ): AsyncResult<Payment | null> {
    const row = await callRpc(
      this.db,
      'payments_get_by_key',
      { p_org: organizationId, p_key: key },
      NullablePayment,
    );
    return row.ok ? ok(row.value === null ? null : toPayment(row.value)) : row;
  }

  async list(query: PaymentListQuery): AsyncResult<Page<Payment>> {
    const rows = await callRpc(
      this.db,
      'payments_list',
      {
        p_org: query.organizationId,
        p_status: query.status ?? null,
        p_flow: query.flow ?? null,
        p_reference_type: query.referenceType ?? null,
        p_reference_id: query.referenceId ?? null,
        p_customer_id: query.customerId ?? null,
        ...keysetArgs(query.page),
      },
      PaymentListSchema,
    );
    return rows.ok ? ok(toPage(rows.value, query.page.limit)) : rows;
  }

  async listForCustomer(_userId: UserId, page: PageRequest): AsyncResult<Page<Payment>> {
    // The function reads auth.uid(): the request client is the signed-in customer.
    const rows = await callRpc(
      this.db,
      'payments_my_payments',
      keysetArgs(page),
      PaymentListSchema,
    );
    return rows.ok ? ok(toPage(rows.value, page.limit)) : rows;
  }

  async create(
    command: CommandMeta & { readonly payment: Payment; readonly onBehalfOfCustomer: boolean },
  ): AsyncResult<{ readonly payment: Payment; readonly created: boolean }> {
    const p = command.payment.props;
    const result = await callRpc(
      command.onBehalfOfCustomer ? this.serviceDb : this.db,
      'payments_create_order',
      {
        p_payment_id: p.id,
        p_org: p.organizationId,
        p_flow: p.flow,
        p_reference_type: p.referenceType,
        p_reference_id: p.referenceId,
        p_customer_id: p.customerId,
        p_provider: p.provider,
        p_collection_mode: p.collectionMode,
        p_gateway_order_id: p.gatewayOrderId,
        p_amount_minor: p.amount.amount.toString(),
        p_currency: p.amount.currency.code,
        p_idempotency_key: p.idempotencyKey,
        p_description: p.description,
        p_metadata: p.metadata,
      },
      CreatedPaymentSchema,
    );
    return result.ok
      ? ok({ payment: toPayment(result.value.payment), created: result.value.created })
      : result;
  }

  async reserveRefund(
    command: CommandMeta & { readonly paymentId: PaymentId; readonly request: RefundRequest },
  ): AsyncResult<PaymentWriteResult> {
    const { request } = command;
    const result = await callRpc(
      this.db,
      'payments_record_refund',
      {
        p_payment_id: command.paymentId,
        p_refund_id: request.refundId,
        p_amount_minor: request.amount.amount.toString(),
        p_reason: request.reason,
        p_idempotency_key: request.idempotencyKey,
        p_correlation_id: command.correlationId,
      },
      RefundWriteSchema,
    );
    return result.ok ? ok(writeResult(result.value)) : result;
  }

  async settleRefund(
    command: CommandMeta & { readonly paymentId: PaymentId; readonly settlement: RefundSettlement },
  ): AsyncResult<PaymentWriteResult> {
    const { settlement } = command;
    const result = await callRpc(
      this.db,
      'payments_settle_refund',
      {
        p_payment_id: command.paymentId,
        p_refund_id: settlement.refundId ?? settlement.newRefundId,
        p_gateway_refund_id: settlement.gatewayRefundId,
        p_amount_minor: settlement.amount.amount.toString(),
        p_outcome: settlement.outcome,
        p_failure_reason: settlement.failureReason,
        p_at: settlement.at.toISOString(),
        p_correlation_id: command.correlationId,
      },
      RefundWriteSchema,
    );
    return result.ok ? ok(writeResult(result.value)) : result;
  }

  async reassignCustomers(
    command: CommandMeta & {
      readonly organizationId: OrganizationId;
      readonly survivor: CustomerId;
      readonly losers: readonly CustomerId[];
    },
  ): AsyncResult<number> {
    const moved = await callRpc(
      this.db,
      'payments_fold_customers',
      {
        p_org: command.organizationId,
        p_survivor: command.survivor,
        p_losers: [...command.losers],
      },
      z.number().int().min(0),
    );
    return moved;
  }
}

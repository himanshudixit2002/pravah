import { err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type InvoiceId, type PaymentId, type PaymentLinkId } from '../../domain/ids';
import { type Payment } from '../../domain/payment';
import { type PaymentLink } from '../../domain/payment-link';
import {
  type CommandMeta,
  type NewPaymentLink,
  type PaymentLinkRepository,
} from '../../domain/ports';
import { mapDbError } from './errors';
import { callRpc, PAYMENT_TABLES, parseWith, selectOne, type PaymentsDb } from './client';
import { PaymentRowSchema, toPayment } from './rows-payments';
import { LinkRowSchema, toLink } from './rows-records';

const CreatedLinkSchema = z.object({
  created: z.boolean(),
  link: LinkRowSchema,
  payment: PaymentRowSchema,
});

/** `payment_links` over Postgres; reads go through RLS (a link is visible with its payment). */
export class SupabasePaymentLinkRepository implements PaymentLinkRepository {
  constructor(private readonly db: PaymentsDb) {}

  async create(
    command: CommandMeta & { readonly link: NewPaymentLink; readonly payment: Payment },
  ): AsyncResult<{
    readonly link: PaymentLink;
    readonly payment: Payment;
    readonly created: boolean;
  }> {
    const p = command.payment.props;
    const result = await callRpc(
      this.db,
      'payments_create_link',
      {
        p_link_id: command.link.id,
        p_payment_id: p.id,
        p_org: p.organizationId,
        p_invoice_id: command.link.invoiceId,
        p_customer_id: p.customerId,
        p_provider: p.provider,
        p_collection_mode: p.collectionMode,
        p_gateway_link_id: command.link.gatewayLinkId,
        p_short_url: command.link.shortUrl,
        p_amount_minor: p.amount.amount.toString(),
        p_currency: p.amount.currency.code,
        p_idempotency_key: p.idempotencyKey,
        p_description: p.description,
        p_expires_at: command.link.expiresAt?.toISOString() ?? null,
      },
      CreatedLinkSchema,
    );
    if (!result.ok) return result;
    return ok({
      link: toLink(result.value.link),
      payment: toPayment(result.value.payment),
      created: result.value.created,
    });
  }

  async findById(id: PaymentLinkId): AsyncResult<PaymentLink | null> {
    const row = await selectOne(
      this.db.from(PAYMENT_TABLES.links).select('*').eq('id', id).maybeSingle(),
      LinkRowSchema,
      PAYMENT_TABLES.links,
    );
    return row.ok ? ok(row.value === null ? null : toLink(row.value)) : row;
  }

  async findByPayment(paymentId: PaymentId): AsyncResult<PaymentLink | null> {
    const row = await selectOne(
      this.db.from(PAYMENT_TABLES.links).select('*').eq('payment_id', paymentId).maybeSingle(),
      LinkRowSchema,
      PAYMENT_TABLES.links,
    );
    return row.ok ? ok(row.value === null ? null : toLink(row.value)) : row;
  }

  async listByInvoice(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<readonly PaymentLink[]> {
    const response = await this.db
      .from(PAYMENT_TABLES.links)
      .select('*')
      .eq('organization_id', organizationId)
      .eq('invoice_id', invoiceId)
      .order('created_at', { ascending: false });
    if (response.error) return err(mapDbError(response.error));
    const rows = parseWith(z.array(LinkRowSchema), response.data, PAYMENT_TABLES.links);
    return rows.ok ? ok(rows.value.map(toLink)) : rows;
  }

  async cancel(
    command: CommandMeta & { readonly linkId: PaymentLinkId },
  ): AsyncResult<PaymentLink> {
    const row = await callRpc(
      this.db,
      'payments_cancel_link',
      { p_link_id: command.linkId, p_correlation_id: command.correlationId },
      LinkRowSchema,
    );
    return row.ok ? ok(toLink(row.value)) : row;
  }
}

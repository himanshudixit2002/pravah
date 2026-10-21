import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import {
  type BillingInvoice,
  type BillingInvoiceId,
  type FileId,
} from '../../domain/billing-invoice';
import {
  type BillingInvoiceRepository,
  type RecordPlatformPaymentCommand,
  type RecordPlatformPaymentResult,
} from '../../domain/ports';
import { type BillingDb } from './client';
import { BillingInvoiceRowSchema, RecordPaymentResultSchema, invoiceFromRow } from './rows';
import { callRpc, fromResponse } from './rpc';

export class SupabaseBillingInvoiceRepository implements BillingInvoiceRepository {
  constructor(private readonly db: BillingDb) {}

  async findById(id: BillingInvoiceId): AsyncResult<BillingInvoice | null> {
    const response = await this.db.from('billing_invoices').select('*').eq('id', id).maybeSingle();
    const row = fromResponse(response, BillingInvoiceRowSchema.nullable(), 'billing_invoices');
    if (!row.ok) return row;
    return ok(row.value === null ? null : invoiceFromRow(row.value));
  }

  async listByOrganization(
    organizationId: OrganizationId,
    limit: number,
  ): AsyncResult<readonly BillingInvoice[]> {
    const response = await this.db
      .from('billing_invoices')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .order('number', { ascending: false })
      .limit(limit);
    const rows = fromResponse(response, z.array(BillingInvoiceRowSchema), 'billing_invoices');
    if (!rows.ok) return rows;
    return ok(rows.value.map(invoiceFromRow));
  }

  async recordPayment(
    command: RecordPlatformPaymentCommand,
  ): AsyncResult<RecordPlatformPaymentResult> {
    const json = await callRpc(
      this.db,
      'billing_record_platform_payment',
      {
        p_org: command.organizationId,
        p_invoice: command.invoiceId,
        p_subscription: command.subscriptionId,
        p_payment: command.paymentId,
        p_amount_minor: command.amount.amount.toString(),
        p_currency: command.amount.currency.code,
        p_paid_at: command.paidAt.toISOString(),
        p_correlation: command.correlationId,
      },
      RecordPaymentResultSchema,
    );
    if (!json.ok) return json;
    return ok({
      invoice: invoiceFromRow(json.value.invoice),
      changed: json.value.changed,
      subscriptionRecovered: json.value.subscriptionRecovered,
    });
  }

  async attachPdf(id: BillingInvoiceId, fileId: FileId): AsyncResult<BillingInvoice> {
    const json = await callRpc(
      this.db,
      'billing_attach_invoice_pdf',
      { p_invoice: id, p_file: fileId },
      BillingInvoiceRowSchema,
    );
    return json.ok ? ok(invoiceFromRow(json.value)) : json;
  }
}

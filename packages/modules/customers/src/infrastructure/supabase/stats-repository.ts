import { ok, type AsyncResult, type CustomerId, type OrganizationId } from '@pravah/kernel';
import {
  type CreditNoteFact,
  type CustomerStatsRepository,
  type InvoiceIssuedFact,
  type InvoicePaymentFact,
  type InvoiceRefFact,
} from '../../domain/ports';
import { type CustomerStats } from '../../domain/stats';
import { FUNCTIONS, TABLES, type SupabaseLike } from './client';
import { failed } from './errors';
import { STATS_COLUMNS, StatsRowSchema, parseRow, parseRows, toCustomerStats } from './rows';

/** Facts about an invoice; `customers_record_sales_fact` re-sums the customer's row in one transaction. */
export type SalesFactKind = 'issued' | 'payment' | 'paid' | 'voided' | 'credit_note';

interface SalesFactArgs {
  readonly p_org: string;
  readonly p_customer: string;
  readonly p_invoice: string;
  readonly p_kind: SalesFactKind;
  readonly p_amount_minor: string | null;
  readonly p_currency: string | null;
  readonly p_at: string | null;
  readonly p_ref: string | null;
}

/** Reads hit `customer_stats` under RLS; writes are worker-side (service role) through the SQL function. */
export class SupabaseCustomerStatsRepository implements CustomerStatsRepository {
  constructor(private readonly db: SupabaseLike) {}

  async get(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<CustomerStats | null> {
    const { data, error } = await this.db
      .from(TABLES.stats)
      .select(STATS_COLUMNS)
      .eq('organization_id', organizationId)
      .eq('customer_id', customerId)
      .maybeSingle();
    if (error) return failed(error);
    if (data === null || data === undefined) return ok(null);
    const row = parseRow(StatsRowSchema, data);
    return row.ok ? ok(toCustomerStats(row.value)) : row;
  }

  async getMany(
    organizationId: OrganizationId,
    customerIds: readonly CustomerId[],
  ): AsyncResult<CustomerStats[]> {
    if (customerIds.length === 0) return ok([]);
    const { data, error } = await this.db
      .from(TABLES.stats)
      .select(STATS_COLUMNS)
      .eq('organization_id', organizationId)
      .in('customer_id', [...new Set(customerIds)]);
    if (error) return failed(error);
    const rows = parseRows(StatsRowSchema, data);
    return rows.ok ? ok(rows.value.map(toCustomerStats)) : rows;
  }

  recordInvoiceIssued(fact: InvoiceIssuedFact): AsyncResult<CustomerStats> {
    return this.record({
      ...this.ref(fact),
      p_kind: 'issued',
      p_amount_minor: fact.grandTotal.amount.toString(),
      p_currency: fact.grandTotal.currency.code,
      p_at: fact.issuedAt.toISOString(),
      p_ref: null,
    });
  }

  recordInvoicePayment(fact: InvoicePaymentFact): AsyncResult<CustomerStats> {
    return this.record({
      ...this.ref(fact),
      p_kind: 'payment',
      p_amount_minor: fact.remaining.amount.toString(),
      p_currency: fact.remaining.currency.code,
      p_at: null,
      p_ref: null,
    });
  }

  recordInvoicePaid(fact: InvoiceRefFact): AsyncResult<CustomerStats> {
    return this.record({
      ...this.ref(fact),
      p_kind: 'paid',
      p_amount_minor: null,
      p_currency: null,
      p_at: null,
      p_ref: null,
    });
  }

  recordInvoiceVoided(fact: InvoiceRefFact): AsyncResult<CustomerStats> {
    return this.record({
      ...this.ref(fact),
      p_kind: 'voided',
      p_amount_minor: null,
      p_currency: null,
      p_at: null,
      p_ref: null,
    });
  }

  recordCreditNote(fact: CreditNoteFact): AsyncResult<CustomerStats> {
    return this.record({
      ...this.ref(fact),
      p_kind: 'credit_note',
      p_amount_minor: fact.total.amount.toString(),
      p_currency: fact.total.currency.code,
      p_at: null,
      p_ref: fact.creditNoteId,
    });
  }

  private ref(fact: InvoiceRefFact): Pick<SalesFactArgs, 'p_org' | 'p_customer' | 'p_invoice'> {
    return { p_org: fact.organizationId, p_customer: fact.customerId, p_invoice: fact.invoiceId };
  }

  private async record(args: SalesFactArgs): AsyncResult<CustomerStats> {
    const { data, error } = await this.db.rpc(FUNCTIONS.recordSalesFact, { ...args });
    if (error) return failed(error);
    const row = parseRow(StatsRowSchema, data);
    return row.ok ? ok(toCustomerStats(row.value)) : row;
  }
}

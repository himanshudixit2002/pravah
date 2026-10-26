import {
  encodeCursor,
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { addDaysToInstant } from '../../domain/dates';
import { type PayablesSummary } from '../../domain/payables';
import { type BillListQuery, type VendorBillRepository, type WriteMeta } from '../../domain/ports';
import { type VendorBillId, type VendorId } from '../../domain/types';
import { type VendorBillProps } from '../../domain/vendor-bill';
import { call, many, one, type PurchasingClientLike } from './client';
import { newestFirst } from './document-repositories';
import { BillRowSchema, billPayload, toBill } from './rows-bills';
import { PayablesSummaryJson, toPayablesSummary } from './rows-expenses';

export const BILL_FUNCTIONS = {
  record: 'purchasing_record_bill',
  void: 'purchasing_void_bill',
  payablesSummary: 'purchasing_payables_summary',
} as const;

export const BILL_SELECT =
  '*, lines:vendor_bill_lines(*), reminders:vendor_bill_reminders(stage, reminded_at)';
const OPEN_STATUSES = ['recorded', 'partially_paid'] as const;

/** Vendor bills: `purchasing_record_bill` / `purchasing_void_bill`, reads under RLS. */
export class SupabaseVendorBillRepository implements VendorBillRepository {
  constructor(private readonly client: PurchasingClientLike) {}

  private async write(
    bill: VendorBillProps,
    asDraft: boolean,
    meta: WriteMeta,
  ): AsyncResult<VendorBillProps> {
    const row = await call(
      this.client,
      BILL_FUNCTIONS.record,
      {
        p_org: bill.organizationId,
        p_bill: billPayload(bill),
        p_as_draft: asDraft,
        // a stored draft is checked against its version; an unknown id is a new bill
        p_expected_version: bill.version,
        p_idempotency_key: meta.idempotencyKey,
        p_correlation_id: meta.correlationId,
      },
      BillRowSchema,
    );
    return row.ok ? ok(toBill(row.value)) : row;
  }

  saveDraft(bill: VendorBillProps, meta: WriteMeta): AsyncResult<VendorBillProps> {
    return this.write(bill, true, meta);
  }

  record(bill: VendorBillProps, meta: WriteMeta): AsyncResult<VendorBillProps> {
    return this.write(bill, false, meta);
  }

  async void(bill: VendorBillProps, meta: WriteMeta): AsyncResult<VendorBillProps> {
    const row = await call(
      this.client,
      BILL_FUNCTIONS.void,
      {
        p_org: bill.organizationId,
        p_bill_id: bill.id,
        p_reason: bill.voidReason ?? '',
        p_expected_version: bill.version,
        p_correlation_id: meta.correlationId,
      },
      BillRowSchema,
    );
    return row.ok ? ok(toBill(row.value)) : row;
  }

  async findById(
    organizationId: OrganizationId,
    id: VendorBillId,
  ): AsyncResult<VendorBillProps | null> {
    const row = await one(
      this.client
        .from('vendor_bills')
        .select(BILL_SELECT)
        .eq('organization_id', organizationId)
        .eq('id', id)
        .maybeSingle(),
      BillRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toBill(row.value)) : row;
  }

  async findByIds(
    organizationId: OrganizationId,
    ids: readonly VendorBillId[],
  ): AsyncResult<readonly VendorBillProps[]> {
    if (ids.length === 0) return ok([]);
    const rows = await many(
      this.client
        .from('vendor_bills')
        .select(BILL_SELECT)
        .eq('organization_id', organizationId)
        .in('id', ids),
      BillRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toBill)) : rows;
  }

  async openBillsOfVendor(
    organizationId: OrganizationId,
    vendorId: VendorId,
  ): AsyncResult<readonly VendorBillProps[]> {
    const rows = await many(
      this.client
        .from('vendor_bills')
        .select(BILL_SELECT)
        .eq('organization_id', organizationId)
        .eq('vendor_id', vendorId)
        .in('status', OPEN_STATUSES)
        .order('due_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(500),
      BillRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toBill)) : rows;
  }

  async list(query: BillListQuery): AsyncResult<Page<VendorBillProps>> {
    let builder = this.client
      .from('vendor_bills')
      .select(BILL_SELECT)
      .eq('organization_id', query.organizationId);
    if (query.statuses !== null) builder = builder.in('status', query.statuses);
    if (query.vendorId !== null) builder = builder.eq('vendor_id', query.vendorId);
    // open bills are exactly those with something outstanding (settling to zero marks them paid)
    if (query.due === 'overdue') {
      builder = builder.in('status', OPEN_STATUSES).lt('due_at', query.asOf.toISOString());
    } else if (query.due === 'due_soon') {
      builder = builder
        .in('status', OPEN_STATUSES)
        .gte('due_at', query.asOf.toISOString())
        .lt('due_at', addDaysToInstant(query.asOf, query.dueSoonDays).toISOString());
    }
    const rows = await many(
      newestFirst(builder, 'bill_date', query.cursor, query.limit),
      BillRowSchema,
    );
    if (!rows.ok) return rows;
    const page = pageFromRows(rows.value, query.limit, (r) => encodeCursor([r.bill_date, r.id]));
    return ok({ items: page.items.map(toBill), nextCursor: page.nextCursor });
  }

  async payablesSummary(
    organizationId: OrganizationId,
    asOf: Date,
    dueSoonDays: number,
    topVendors: number,
  ): AsyncResult<PayablesSummary> {
    const summary = await call(
      this.client,
      BILL_FUNCTIONS.payablesSummary,
      {
        p_org: organizationId,
        p_as_of: asOf.toISOString(),
        p_due_soon_days: dueSoonDays,
        p_top: topVendors,
      },
      PayablesSummaryJson,
    );
    return summary.ok ? ok(toPayablesSummary(summary.value)) : summary;
  }
}

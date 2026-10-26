import { err, normalizePageRequest, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetBillInputSchema,
  ListBillsInputSchema,
  type GetBillInput,
  type ListBillsInput,
  type VendorBillDto,
  type VendorBillPageDto,
} from '../../contracts/bills';
import {
  GetPayablesSummaryInputSchema,
  ListDebitNotesInputSchema,
  ListVendorPaymentsInputSchema,
  type DebitNotePageDto,
  type GetPayablesSummaryInput,
  type ListDebitNotesInput,
  type ListVendorPaymentsInput,
  type PayablesSummaryDto,
  type VendorPaymentPageDto,
} from '../../contracts/settlements';
import { PurchasingErrors } from '../../domain/errors';
import { type VendorBillId, type VendorId } from '../../domain/types';
import { VIEW_PERMISSIONS, requireAny } from '../access';
import { type PurchasingDeps } from '../deps';
import { toDebitNoteDto, toPayablesSummaryDto, toVendorBillDto, toVendorPaymentDto } from '../dto';
import { parseInput } from '../validate';

const DEFAULT_DUE_SOON_DAYS = 7;

/** Bills, newest first, by status, vendor and due state (overdue, due within N days). */
export class ListBillsQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'bills'>) {}

  async execute(input: ListBillsInput, ctx: ActorContext): AsyncResult<VendorBillPageDto> {
    const orgId = requireAny(ctx, VIEW_PERMISSIONS.purchases);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListBillsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = normalizePageRequest(parsed.value);
    const asOf = ctx.clock.now();
    const listed = await this.deps.bills.list({
      organizationId: orgId.value,
      statuses: parsed.value.statuses ?? null,
      vendorId: (parsed.value.vendorId ?? null) as VendorId | null,
      due: parsed.value.due ?? null,
      dueSoonDays: parsed.value.dueSoonDays ?? DEFAULT_DUE_SOON_DAYS,
      asOf,
      limit: page.limit,
      cursor: page.cursor ?? null,
    });
    if (!listed.ok) return listed;
    return ok({
      items: listed.value.items.map((b) => toVendorBillDto(b, asOf)),
      nextCursor: listed.value.nextCursor,
    });
  }
}

export class GetBillQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'bills'>) {}

  async execute(input: GetBillInput, ctx: ActorContext): AsyncResult<VendorBillDto> {
    const orgId = requireAny(ctx, VIEW_PERMISSIONS.purchases);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(GetBillInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.bills.findById(orgId.value, parsed.value.billId as VendorBillId);
    if (!found.ok) return found;
    return found.value === null
      ? err(PurchasingErrors.BillNotFound({ billId: parsed.value.billId }))
      : ok(toVendorBillDto(found.value, ctx.clock.now()));
  }
}

/** Payments, newest first, by vendor or bill. */
export class ListVendorPaymentsQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'payments'>) {}

  async execute(
    input: ListVendorPaymentsInput,
    ctx: ActorContext,
  ): AsyncResult<VendorPaymentPageDto> {
    const orgId = requireAny(ctx, VIEW_PERMISSIONS.purchases);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListVendorPaymentsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = normalizePageRequest(parsed.value);
    const listed = await this.deps.payments.list({
      organizationId: orgId.value,
      vendorId: (parsed.value.vendorId ?? null) as VendorId | null,
      billId: (parsed.value.billId ?? null) as VendorBillId | null,
      limit: page.limit,
      cursor: page.cursor ?? null,
    });
    if (!listed.ok) return listed;
    return ok({
      items: listed.value.items.map(toVendorPaymentDto),
      nextCursor: listed.value.nextCursor,
    });
  }
}

/** Debit notes, newest first, by bill or vendor. */
export class ListDebitNotesQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'debitNotes'>) {}

  async execute(input: ListDebitNotesInput, ctx: ActorContext): AsyncResult<DebitNotePageDto> {
    const orgId = requireAny(ctx, VIEW_PERMISSIONS.purchases);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListDebitNotesInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = normalizePageRequest(parsed.value);
    const listed = await this.deps.debitNotes.list({
      organizationId: orgId.value,
      billId: (parsed.value.billId ?? null) as VendorBillId | null,
      vendorId: (parsed.value.vendorId ?? null) as VendorId | null,
      limit: page.limit,
      cursor: page.cursor ?? null,
    });
    if (!listed.ok) return listed;
    return ok({
      items: listed.value.items.map(toDebitNoteDto),
      nextCursor: listed.value.nextCursor,
    });
  }
}

/** Payables dashboard: outstanding, overdue, due soon, aging buckets and the largest vendors. */
export class GetPayablesSummaryQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'bills'>) {}

  async execute(
    input: GetPayablesSummaryInput,
    ctx: ActorContext,
  ): AsyncResult<PayablesSummaryDto> {
    const orgId = requireAny(ctx, VIEW_PERMISSIONS.purchases);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(GetPayablesSummaryInputSchema, input);
    if (!parsed.ok) return parsed;
    const summary = await this.deps.bills.payablesSummary(
      orgId.value,
      parsed.value.asOf === undefined ? ctx.clock.now() : new Date(parsed.value.asOf),
      parsed.value.dueSoonDays ?? DEFAULT_DUE_SOON_DAYS,
      parsed.value.topVendors ?? 5,
    );
    return summary.ok ? ok(toPayablesSummaryDto(summary.value)) : summary;
  }
}

import {
  Quantity,
  err,
  ok,
  requireBranchAccess,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type DebitNoteDto } from '../contracts/settlements';
import { buildDebitNote, planDebitNote, type DebitRequest } from '../domain/debit-note';
import { type VendorBillProps } from '../domain/vendor-bill';
import { PurchasingErrors } from '../domain/errors';
import {
  type DebitNoteReason,
  type GoodsReceiptLineId,
  type LocationId,
  type VendorBillLineId,
} from '../domain/types';
import { writeMeta } from './access';
import { type PurchasingDeps } from './deps';
import { toDebitNoteDto } from './dto';
import { loadBill } from './loaders';
import { computeTaxes } from './tax';
import { moneyOf, textOrNull } from './validate';

export type DebitNoteDeps = Pick<
  PurchasingDeps,
  'bills' | 'receipts' | 'debitNotes' | 'taxCalculator' | 'ids'
>;

/** A requested line as it arrives: the quantity is a decimal string in the bill line's unit. */
export interface DebitLineRequest {
  readonly billLineId: string;
  readonly quantity: string | null;
  readonly amount: { readonly amount: string; readonly currency: string } | null;
}

export interface DebitNoteRequest {
  readonly billId: string;
  readonly reason: DebitNoteReason;
  readonly issuedAt?: string | undefined;
  readonly notes?: string | null | undefined;
  readonly lines: readonly DebitLineRequest[];
  readonly returnGoods: boolean;
  readonly idempotencyKey?: string | undefined;
}

function toRequests(
  bill: VendorBillProps,
  lines: readonly DebitLineRequest[],
): Result<DebitRequest[], DomainError> {
  const requests: DebitRequest[] = [];
  for (const line of lines) {
    const unit = bill.lines.find((l) => l.id === line.billLineId)?.quantity?.unit ?? 'unit';
    const amount = line.amount === null ? null : moneyOf(line.amount);
    if (amount !== null && !amount.ok) return amount;
    requests.push({
      billLineId: line.billLineId as VendorBillLineId,
      quantity: line.quantity === null ? null : Quantity.of(line.quantity, unit),
      amount: amount?.value ?? null,
    });
  }
  return ok(requests);
}

async function returnLocations(
  deps: DebitNoteDeps,
  organizationId: OrganizationId,
  receiptLineIds: readonly GoodsReceiptLineId[],
): AsyncResult<ReadonlyMap<string, LocationId>> {
  if (receiptLineIds.length === 0) return ok(new Map());
  const found = await deps.receipts.findLines(organizationId, receiptLineIds);
  if (!found.ok) return found;
  return ok(new Map(found.value.map((v) => [v.line.id as string, v.locationId])));
}

/**
 * The flow both debit-note use cases share: plan the lines against the bill, find where returned
 * goods leave from, price the GST with the bill's own tax context, build the note against the bill
 * (caps) and issue it in one unit of work.
 */
export async function issueDebitNote(
  deps: DebitNoteDeps,
  ctx: ActorContext,
  organizationId: OrganizationId,
  request: DebitNoteRequest,
): AsyncResult<DebitNoteDto> {
  const bill = await loadBill(deps, organizationId, request.billId);
  if (!bill.ok) return bill;
  const requests = toRequests(bill.value, request.lines);
  if (!requests.ok) return requests;
  const plans = planDebitNote(bill.value, requests.value, request.returnGoods);
  if (!plans.ok) return plans;
  const receiptLineIds = plans.value.flatMap((p) =>
    p.returnedQuantity !== null && p.billLine.goodsReceiptLineId !== null
      ? [p.billLine.goodsReceiptLineId]
      : [],
  );
  const locations = await returnLocations(deps, organizationId, receiptLineIds);
  if (!locations.ok) return locations;
  for (const location of locations.value.values()) {
    const access = requireBranchAccess(ctx, location);
    if (!access.ok) return access;
  }
  const taxes = computeTaxes(
    deps.taxCalculator,
    bill.value.taxContext,
    plans.value.map((p, i) => ({
      lineId: String(i),
      amount: p.taxableAmount,
      quantity: p.quantity ?? Quantity.of(1, 'unit'),
      rateBasisPoints: p.billLine.taxRateBasisPoints,
      cessBasisPoints: p.billLine.cessBasisPoints,
      supplyType: p.billLine.supplyType,
    })),
    bill.value.currency,
  );
  if (!taxes.ok) return taxes;
  const now = ctx.clock.now();
  const lines = [];
  for (const [i, plan] of plans.value.entries()) {
    const taxed = taxes.value.lines[i];
    if (taxed === undefined) return err(PurchasingErrors.TotalsMismatch({ line: i }));
    const receiptLine = plan.billLine.goodsReceiptLineId;
    lines.push({
      ...plan,
      id: deps.ids.next<'DebitNoteLineId'>(),
      taxAmount: taxed.taxAmount,
      locationId: receiptLine === null ? null : (locations.value.get(receiptLine) ?? null),
    });
  }
  const built = buildDebitNote({
    id: deps.ids.next<'DebitNoteId'>(),
    organizationId,
    bill: bill.value,
    lines,
    taxBreakup: taxes.value.breakup,
    reason: request.reason,
    notes: textOrNull(request.notes),
    issuedAt: request.issuedAt === undefined ? now : new Date(request.issuedAt),
    now,
  });
  if (!built.ok) return built;
  const issued = await deps.debitNotes.issue(
    built.value.note,
    writeMeta(ctx, request.idempotencyKey),
  );
  return issued.ok ? ok(toDebitNoteDto(issued.value.note)) : issued;
}

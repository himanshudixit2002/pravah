import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RecordVendorPaymentInputSchema,
  type RecordVendorPaymentInput,
  type VendorPaymentDto,
} from '../contracts/settlements';
import {
  allocateOldestFirst,
  settleBills,
  type PaymentAllocation,
  type VendorPaymentProps,
} from '../domain/payment';
import { type MoneyAccountId, type VendorBillId } from '../domain/types';
import { PERMISSIONS, requireManage, writeMeta } from './access';
import { type PurchasingDeps } from './deps';
import { toVendorPaymentDto } from './dto';
import { loadVendor } from './loaders';
import { moneyOf, parseInput, textOrNull } from './validate';

/**
 * Pays a vendor: named bills, or an amount spread over the oldest due open bills. Each bill gets its
 * own payment row (sharing a group id) and its own `VendorBillPaid`; paying more than a bill owes is
 * refused. Archived vendors can still be paid for what they are owed.
 */
export class RecordVendorPaymentUseCase {
  constructor(
    private readonly deps: Pick<PurchasingDeps, 'vendors' | 'bills' | 'payments' | 'ids'>,
  ) {}

  async execute(
    input: RecordVendorPaymentInput,
    ctx: ActorContext,
  ): AsyncResult<VendorPaymentDto[]> {
    const orgId = requireManage(ctx, PERMISSIONS.purchase);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(RecordVendorPaymentInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const vendor = await loadVendor(this.deps, orgId.value, p.vendorId);
    if (!vendor.ok) return vendor;
    let allocations: readonly PaymentAllocation[];
    if (p.amount !== undefined) {
      const amount = moneyOf(p.amount);
      if (!amount.ok) return amount;
      const open = await this.deps.bills.openBillsOfVendor(orgId.value, vendor.value.id);
      if (!open.ok) return open;
      const spread = allocateOldestFirst(amount.value, open.value);
      if (!spread.ok) return spread;
      allocations = spread.value;
    } else {
      const named: PaymentAllocation[] = [];
      for (const a of p.allocations ?? []) {
        const amount = moneyOf(a.amount);
        if (!amount.ok) return amount;
        named.push({ billId: a.billId as VendorBillId, amount: amount.value });
      }
      allocations = named;
    }
    const bills = await this.deps.bills.findByIds(
      orgId.value,
      allocations.map((a) => a.billId),
    );
    if (!bills.ok) return bills;
    const now = ctx.clock.now();
    // Fail early with the precise error; the repository re-checks under its row locks.
    const settled = settleBills(vendor.value.id, allocations, bills.value, now);
    if (!settled.ok) return settled;
    const groupId = this.deps.ids.next<'VendorPaymentId'>();
    const paidAt = p.paidAt === undefined ? now : new Date(p.paidAt);
    const payments: VendorPaymentProps[] = allocations.map((a, index) => ({
      id: index === 0 ? groupId : this.deps.ids.next<'VendorPaymentId'>(),
      organizationId: orgId.value,
      groupId,
      vendorId: vendor.value.id,
      billId: a.billId,
      amount: a.amount,
      method: p.method,
      bankAccountId: (p.bankAccountId ?? null) as MoneyAccountId | null,
      reference: textOrNull(p.reference),
      paidAt,
      notes: textOrNull(p.notes),
      createdAt: now,
    }));
    const recorded = await this.deps.payments.record(payments, writeMeta(ctx, p.idempotencyKey));
    return recorded.ok ? ok(recorded.value.payments.map(toVendorPaymentDto)) : recorded;
  }
}

import { Money, Quantity, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RecordVendorBillInputSchema,
  type RecordVendorBillInput,
  type VendorBillDto,
} from '../contracts/bills';
import { PurchasingErrors } from '../domain/errors';
import { documentTotals } from '../domain/taxes';
import { type FileId, type PurchaseOrderId } from '../domain/types';
import {
  draftVendorBill,
  recordBill,
  reviseDraftBill,
  type VendorBillContent,
  type VendorBillProps,
} from '../domain/vendor-bill';
import { dueDateFor } from '../domain/vendor';
import { PERMISSIONS, checkVersion, requireManage, writeMeta } from './access';
import { buildBillLines } from './bill-lines';
import { type PurchasingDeps } from './deps';
import { toVendorBillDto } from './dto';
import { loadActiveVendor, loadBill, loadPurchaseOrder } from './loaders';
import { DOCUMENT_CURRENCY } from './order-content';
import { computeTaxes, resolveTaxContext } from './tax';
import { parseInput, textOrNull } from './validate';

type Deps = Pick<
  PurchasingDeps,
  | 'vendors'
  | 'purchaseOrders'
  | 'receipts'
  | 'bills'
  | 'catalog'
  | 'expenseCategories'
  | 'business'
  | 'taxCalculator'
  | 'ids'
>;

/**
 * Records a vendor bill (`BILL/<fiscal year>/<n>`), from goods receipts, an order or standalone, or
 * saves it as a draft. GST input comes from the tax module's calculator (CGST + SGST or IGST, cess,
 * reverse charge); stock lines bill received quantities and never more. Recording appends
 * `VendorBillRecorded`, which accounting posts and the GST ledger reads.
 */
export class RecordVendorBillUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: RecordVendorBillInput, ctx: ActorContext): AsyncResult<VendorBillDto> {
    const orgId = requireManage(ctx, PERMISSIONS.purchase);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(RecordVendorBillInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    let existing: VendorBillProps | null = null;
    if (p.billId !== undefined) {
      const loaded = await loadBill(this.deps, orgId.value, p.billId);
      if (!loaded.ok) return loaded;
      const fresh = checkVersion(loaded.value.version, p.expectedVersion ?? 0, 'vendor bill');
      if (!fresh.ok) return fresh;
      existing = loaded.value;
    }
    const vendor = await loadActiveVendor(this.deps, orgId.value, p.vendorId);
    if (!vendor.ok) return vendor;
    if (p.purchaseOrderId !== undefined && p.purchaseOrderId !== null) {
      const order = await loadPurchaseOrder(this.deps, orgId.value, p.purchaseOrderId);
      if (!order.ok) return order;
      if (order.value.vendorId !== vendor.value.id)
        return err(PurchasingErrors.VendorMismatch({ purchaseOrderId: order.value.id }));
    }
    const context = await resolveTaxContext(this.deps.business, orgId.value, vendor.value, {
      reverseCharge: p.reverseCharge ?? false,
      placeOfSupplyStateCode: p.placeOfSupplyStateCode,
    });
    if (!context.ok) return context;
    const untaxed = await buildBillLines(this.deps, orgId.value, vendor.value.id, p.lines);
    if (!untaxed.ok) return untaxed;
    const taxes = computeTaxes(
      this.deps.taxCalculator,
      context.value,
      untaxed.value.map((l) => ({
        lineId: l.id,
        amount: l.taxableAmount,
        // Amount-only lines count as one unit (only per-unit cess reads the quantity).
        quantity: l.quantity ?? Quantity.of(1, 'unit'),
        rateBasisPoints: l.taxRateBasisPoints,
        cessBasisPoints: l.cessBasisPoints,
        supplyType: l.supplyType,
      })),
      DOCUMENT_CURRENCY,
    );
    if (!taxes.ok) return taxes;
    const lines = untaxed.value.map((l, i) => ({
      ...l,
      taxAmount: taxes.value.lines[i]?.taxAmount ?? Money.zero(DOCUMENT_CURRENCY),
    }));
    const billDate = new Date(p.billDate);
    const content: VendorBillContent = {
      vendorId: vendor.value.id,
      vendorInvoiceNumber: textOrNull(p.vendorInvoiceNumber),
      purchaseOrderId: (p.purchaseOrderId ?? null) as PurchaseOrderId | null,
      billDate,
      dueAt:
        p.dueAt === undefined
          ? dueDateFor(vendor.value, billDate)
          : p.dueAt === null
            ? null
            : new Date(p.dueAt),
      taxContext: context.value,
      currency: DOCUMENT_CURRENCY,
      lines,
      taxBreakup: taxes.value.breakup,
      totals: documentTotals(lines, DOCUMENT_CURRENCY, context.value.reverseCharge),
      notes: textOrNull(p.notes),
      attachmentFileId: (p.attachmentFileId ?? null) as FileId | null,
    };
    const now = ctx.clock.now();
    const bill =
      existing === null
        ? draftVendorBill({
            id: this.deps.ids.next<'VendorBillId'>(),
            organizationId: orgId.value,
            content,
            now,
          })
        : reviseDraftBill(existing, content, now);
    if (!bill.ok) return bill;
    const meta = writeMeta(ctx, p.idempotencyKey);
    if (p.saveAsDraft === true) {
      const saved = await this.deps.bills.saveDraft(bill.value, meta);
      return saved.ok ? ok(toVendorBillDto(saved.value, now)) : saved;
    }
    const recorded = recordBill(bill.value, now);
    if (!recorded.ok) return recorded;
    const stored = await this.deps.bills.record(recorded.value, meta);
    return stored.ok ? ok(toVendorBillDto(stored.value, now)) : stored;
  }
}

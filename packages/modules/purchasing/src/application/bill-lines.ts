import {
  Money,
  Quantity,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Result,
  type DomainError,
} from '@pravah/kernel';
import { type z } from 'zod';
import { type BillLineInputSchema } from '../contracts/bills';
import { lineValue } from '../domain/amounts';
import { PurchasingErrors } from '../domain/errors';
import { unbilledQuantity } from '../domain/goods-receipt';
import { type ProductFacts, type ReceiptLineView } from '../domain/ports';
import { type GoodsReceiptLineId, type VariantId, type VendorId } from '../domain/types';
import { type VendorBillLine } from '../domain/vendor-bill';
import { type PurchasingDeps } from './deps';
import { DOCUMENT_CURRENCY } from './order-content';
import { moneyOf } from './validate';

type BillLineInput = z.output<typeof BillLineInputSchema>;
export type UntaxedBillLine = Omit<VendorBillLine, 'taxAmount'>;

type Deps = Pick<PurchasingDeps, 'receipts' | 'catalog' | 'expenseCategories' | 'ids'>;

async function receiptLinesFor(
  deps: Deps,
  organizationId: OrganizationId,
  vendorId: VendorId,
  inputs: readonly BillLineInput[],
): AsyncResult<ReadonlyMap<string, ReceiptLineView>> {
  const ids = inputs.flatMap((l) =>
    l.kind === 'inventory' ? [l.goodsReceiptLineId as GoodsReceiptLineId] : [],
  );
  if (ids.length === 0) return ok(new Map());
  const found = await deps.receipts.findLines(organizationId, ids);
  if (!found.ok) return found;
  const byId = new Map(found.value.map((v) => [v.line.id as string, v]));
  for (const id of ids) {
    const view = byId.get(id);
    if (view === undefined) return err(PurchasingErrors.LineNotFound({ goodsReceiptLineId: id }));
    if (view.vendorId !== vendorId)
      return err(PurchasingErrors.VendorMismatch({ receiptId: view.receiptId }));
  }
  return ok(byId);
}

async function checkCategories(
  deps: Deps,
  organizationId: OrganizationId,
  inputs: readonly BillLineInput[],
): AsyncResult<void> {
  const keys = inputs.flatMap((l) => (l.kind === 'expense' ? [l.expenseCategoryKey] : []));
  if (keys.length === 0) return ok();
  const categories = await deps.expenseCategories.ensureDefaults(organizationId);
  if (!categories.ok) return categories;
  const active = new Set(categories.value.filter((c) => c.isActive).map((c) => c.key));
  const missing = keys.find((k) => !active.has(k));
  return missing === undefined
    ? ok()
    : err(PurchasingErrors.CategoryNotFound({ categoryKey: missing }));
}

function priced(
  line: {
    amount?: { amount: string; currency: string } | undefined;
    quantity?: string | undefined;
    unitCost?: { amount: string; currency: string } | undefined;
  },
  unit: ProductFacts['unit'],
): Result<{ quantity: Quantity | null; unitCost: Money | null; taxable: Money }, DomainError> {
  if (line.amount !== undefined) {
    const amount = moneyOf(line.amount);
    return amount.ok ? ok({ quantity: null, unitCost: null, taxable: amount.value }) : amount;
  }
  const cost = moneyOf(line.unitCost ?? { amount: '0', currency: DOCUMENT_CURRENCY });
  if (!cost.ok) return cost;
  const quantity = Quantity.of(line.quantity ?? '0', unit);
  return ok({ quantity, unitCost: cost.value, taxable: lineValue(cost.value, quantity) });
}

/**
 * Turns bill line inputs into priced lines. Stock lines come from goods receipt lines of the same
 * vendor (quantity and cost default to what is unbilled; billing more is refused here and again in
 * the repository); expense lines need a live category; catalog facts fill HSN/SAC and GST rates.
 */
export async function buildBillLines(
  deps: Deps,
  organizationId: OrganizationId,
  vendorId: VendorId,
  inputs: readonly BillLineInput[],
): AsyncResult<UntaxedBillLine[]> {
  const receiptLines = await receiptLinesFor(deps, organizationId, vendorId, inputs);
  if (!receiptLines.ok) return receiptLines;
  const categories = await checkCategories(deps, organizationId, inputs);
  if (!categories.ok) return categories;
  const variantIds = [
    ...[...receiptLines.value.values()].map((v) => v.line.variantId as string),
    ...inputs.flatMap((l) =>
      l.kind === 'expense' && l.variantId !== undefined ? [l.variantId] : [],
    ),
  ];
  const snapshots =
    variantIds.length === 0
      ? ok([])
      : await deps.catalog.snapshots(organizationId, [...new Set(variantIds)] as VariantId[]);
  if (!snapshots.ok) return snapshots;
  const facts = new Map(snapshots.value.map((f) => [f.variantId as string, f]));
  const lines: UntaxedBillLine[] = [];
  for (const [index, input] of inputs.entries()) {
    const common = {
      id: deps.ids.next<'VendorBillLineId'>(),
      lineNo: index + 1,
      supplyType: input.supplyType ?? ('taxable' as const),
      debitedTaxable: Money.zero(DOCUMENT_CURRENCY),
      debitedTax: Money.zero(DOCUMENT_CURRENCY),
    };
    if (input.kind === 'inventory') {
      const view = receiptLines.value.get(input.goodsReceiptLineId);
      if (view === undefined)
        return err(PurchasingErrors.LineNotFound({ goodsReceiptLineId: input.goodsReceiptLineId }));
      const unit = view.line.quantity.unit;
      const quantity =
        input.quantity === undefined
          ? unbilledQuantity(view.line)
          : Quantity.of(input.quantity, unit);
      if (!quantity.isPositive() || quantity.compare(unbilledQuantity(view.line)) > 0) {
        return err(
          PurchasingErrors.OverBilled({
            goodsReceiptLineId: view.line.id,
            unbilled: unbilledQuantity(view.line).toDecimalString(),
            requested: quantity.toDecimalString(),
          }),
        );
      }
      const cost = input.unitCost === undefined ? ok(view.line.unitCost) : moneyOf(input.unitCost);
      if (!cost.ok) return cost;
      const product = facts.get(view.line.variantId);
      lines.push({
        ...common,
        kind: 'inventory',
        goodsReceiptLineId: view.line.id,
        productId: view.line.productId,
        variantId: view.line.variantId,
        expenseCategoryKey: null,
        description: view.line.description,
        hsnSac: input.hsnSac ?? view.line.hsnSac,
        quantity,
        unitCost: cost.value,
        taxRateBasisPoints: input.taxRateBasisPoints ?? product?.taxRateBasisPoints ?? 0,
        cessBasisPoints: input.cessBasisPoints ?? product?.cessBasisPoints ?? 0,
        taxableAmount: lineValue(cost.value, quantity),
        debitedQuantity: Quantity.zero(unit),
      });
      continue;
    }
    const service =
      input.kind === 'expense' && input.variantId !== undefined
        ? facts.get(input.variantId)
        : undefined;
    if (input.kind === 'expense' && input.variantId !== undefined && service === undefined)
      return err(PurchasingErrors.ProductNotFound({ variantId: input.variantId }));
    const amounts = priced(input, service?.unit ?? 'unit');
    if (!amounts.ok) return amounts;
    lines.push({
      ...common,
      kind: input.kind,
      goodsReceiptLineId: null,
      productId: service?.productId ?? null,
      variantId: service?.variantId ?? null,
      expenseCategoryKey: input.kind === 'expense' ? input.expenseCategoryKey : null,
      description: input.description,
      hsnSac: input.hsnSac ?? service?.hsnSac ?? null,
      quantity: amounts.value.quantity,
      unitCost: amounts.value.unitCost,
      taxRateBasisPoints: input.taxRateBasisPoints ?? service?.taxRateBasisPoints ?? 0,
      cessBasisPoints: input.cessBasisPoints ?? service?.cessBasisPoints ?? 0,
      taxableAmount: amounts.value.taxable,
      debitedQuantity:
        amounts.value.quantity === null ? null : Quantity.zero(amounts.value.quantity.unit),
    });
  }
  return ok(lines);
}

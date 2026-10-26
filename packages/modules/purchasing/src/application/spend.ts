import {
  CommonErrors,
  Quantity,
  err,
  ok,
  requireBranchAccess,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { PurchasingErrors } from '../domain/errors';
import { documentTotals, type DocumentTotals, type TaxBreakupEntry } from '../domain/taxes';
import { type LocationId, type VendorId } from '../domain/types';
import { chargesGst } from '../domain/vendor';
import { type PurchasingDeps } from './deps';
import { loadActiveVendor } from './loaders';
import { DOCUMENT_CURRENCY } from './order-content';
import { computeTaxes, resolveTaxContext } from './tax';
import { moneyOf } from './validate';

export type SpendDeps = Pick<
  PurchasingDeps,
  'vendors' | 'expenseCategories' | 'business' | 'taxCalculator'
>;

/** The money facts an expense and a recurring template share (contract fields). */
export interface SpendInput {
  readonly categoryKey: string;
  readonly vendorId?: string | null | undefined;
  readonly branchId?: string | null | undefined;
  readonly amount: { readonly amount: string; readonly currency: string };
  readonly amountIncludesTax?: boolean | undefined;
  readonly taxRateBasisPoints?: number | undefined;
  readonly supplierStateCode?: string | undefined;
}

export interface PricedSpend {
  readonly vendorId: VendorId | null;
  readonly branchId: LocationId | null;
  readonly taxRateBasisPoints: number;
  readonly totals: DocumentTotals;
  readonly taxBreakup: readonly TaxBreakupEntry[];
}

/**
 * Checks the category, vendor and branch of a spend and prices its GST input: a rate applies only
 * when the supplier charges GST (no vendor named, or a registered one). Amounts may include the tax
 * (a shop receipt) or exclude it.
 */
export async function priceSpend(
  deps: SpendDeps,
  ctx: ActorContext,
  organizationId: OrganizationId,
  input: SpendInput,
): AsyncResult<PricedSpend> {
  const categories = await deps.expenseCategories.ensureDefaults(organizationId);
  if (!categories.ok) return categories;
  if (!categories.value.some((c) => c.key === input.categoryKey && c.isActive))
    return err(PurchasingErrors.CategoryNotFound({ categoryKey: input.categoryKey }));
  let vendor = null;
  if (input.vendorId !== undefined && input.vendorId !== null) {
    const loaded = await loadActiveVendor(deps, organizationId, input.vendorId);
    if (!loaded.ok) return loaded;
    vendor = loaded.value;
  }
  const branchId =
    input.branchId === undefined || input.branchId === null ? null : (input.branchId as LocationId);
  const access = requireBranchAccess(ctx, branchId);
  if (!access.ok) return access;
  const rate = input.taxRateBasisPoints ?? 0;
  if (rate > 0 && vendor !== null && !chargesGst(vendor))
    return err(
      CommonErrors.ValidationFailed({
        field: 'taxRateBasisPoints',
        reason: 'this vendor charges no GST',
      }),
    );
  const amount = moneyOf(input.amount);
  if (!amount.ok) return amount;
  const context = await resolveTaxContext(deps.business, organizationId, vendor, {
    reverseCharge: false,
    supplierStateCode: input.supplierStateCode,
    chargesGstWithoutVendor: rate > 0,
  });
  if (!context.ok) return context;
  const taxes = computeTaxes(
    deps.taxCalculator,
    rate > 0 ? context.value : { ...context.value, chargesGst: false },
    [
      {
        lineId: 'spend',
        amount: amount.value,
        quantity: Quantity.of(1, 'unit'),
        rateBasisPoints: rate,
        cessBasisPoints: 0,
        supplyType: 'taxable',
        inclusive: input.amountIncludesTax ?? false,
      },
    ],
    DOCUMENT_CURRENCY,
  );
  if (!taxes.ok) return taxes;
  const line = taxes.value.lines[0];
  if (line === undefined) return err(PurchasingErrors.TotalsMismatch());
  return ok({
    vendorId: vendor?.id ?? null,
    branchId,
    taxRateBasisPoints: rate,
    totals: documentTotals([line], DOCUMENT_CURRENCY, false),
    taxBreakup: taxes.value.breakup,
  });
}

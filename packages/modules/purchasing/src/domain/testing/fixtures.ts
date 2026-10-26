import {
  Money,
  Quantity,
  asId,
  type Id,
  type OrganizationId,
  type UnitCode,
  type UserId,
} from '@pravah/kernel';
import { lineValue } from '../amounts';
import {
  documentTotals,
  type DocumentTotals,
  type TaxBreakupEntry,
  type TaxContext,
} from '../taxes';
import { type VendorBillContent, type VendorBillLine, type VendorBillProps } from '../vendor-bill';
import { createVendor, type VendorFields, type VendorProps } from '../vendor';
import { type BillLineKind, type VendorId } from '../types';

/**
 * Deterministic building blocks for this module's tests (and other modules' tests through the
 * public API). Built from runtime packages only, so loading it never pulls in Vitest.
 */
export const FIXTURE_ORG = asId<'OrganizationId'>(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
) as OrganizationId;
export const FIXTURE_ACTOR = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001') as UserId;
export const FIXTURE_NOW = new Date('2026-04-10T06:30:00.000Z');

let counter = 0;
/** A fresh UUID-shaped id for fixtures (`f0000000-0000-4000-8000-...`). */
export function fixtureId<B extends string>(): Id<B> {
  counter += 1;
  return asId<B>(`f0000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`);
}

export const inr = (rupees: number | string): Money => Money.fromMajor(rupees, 'INR');
export const paise = (minor: number | bigint): Money => Money.of(minor, 'INR');
export const qty = (value: number | string, unit: UnitCode = 'pcs'): Quantity =>
  Quantity.of(value, unit);

export const INTRA_STATE: TaxContext = {
  supplierStateCode: '27',
  placeOfSupplyStateCode: '27',
  chargesGst: true,
  reverseCharge: false,
};

export function aVendor(
  fields: Partial<VendorFields> = {},
  id: VendorId = fixtureId(),
): VendorProps {
  const created = createVendor({
    id,
    organizationId: FIXTURE_ORG,
    fields: { paymentTermsDays: 30, ...fields, name: fields.name ?? 'Sharma Traders' },
    now: FIXTURE_NOW,
  });
  if (!created.ok) throw new Error(created.error.toString());
  return created.value;
}

/**
 * Intra-state GST split the way the calculator does it for line rounding: each half of the line's
 * rate rounded half-up on its own, one CGST and one SGST row per rate.
 */
export function intraStateTax(
  lines: readonly { readonly taxableAmount: Money; readonly taxRateBasisPoints: number }[],
): { readonly taxes: readonly Money[]; readonly breakup: readonly TaxBreakupEntry[] } {
  const groups = new Map<number, { taxable: Money; tax: Money }>();
  const taxes = lines.map((line) => {
    const half = line.taxableAmount.multiplyRational(BigInt(line.taxRateBasisPoints), 20_000n);
    const group = groups.get(line.taxRateBasisPoints) ?? {
      taxable: Money.zero('INR'),
      tax: Money.zero('INR'),
    };
    groups.set(line.taxRateBasisPoints, {
      taxable: group.taxable.add(line.taxableAmount),
      tax: group.tax.add(half),
    });
    return half.add(half);
  });
  const breakup: TaxBreakupEntry[] = [];
  for (const taxType of ['CGST', 'SGST'] as const) {
    for (const [rate, group] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
      if (rate === 0) continue;
      breakup.push({
        taxType,
        rateBasisPoints: BigInt(rate / 2),
        taxableAmount: group.taxable,
        taxAmount: group.tax,
      });
    }
  }
  return { taxes, breakup };
}

export interface BillLineSpec {
  readonly kind?: BillLineKind;
  readonly quantity?: number | null;
  readonly unitCost?: number;
  readonly amount?: number;
  readonly rate?: number;
  readonly receiptLineId?: string | null;
  readonly categoryKey?: string | null;
}

/** Bill content with lines taxed intra-state (18% by default) and consistent totals. */
export function billContent(
  vendorId: VendorId,
  specs: readonly BillLineSpec[],
  overrides: Partial<VendorBillContent> = {},
): VendorBillContent {
  const context = overrides.taxContext ?? INTRA_STATE;
  const priced = specs.map((spec, index) => {
    const kind = spec.kind ?? 'inventory';
    const quantity =
      spec.quantity === null ? null : qty(spec.quantity ?? (kind === 'inventory' ? 2 : 1));
    const unitCost = quantity === null ? null : inr(spec.unitCost ?? 100);
    const taxableAmount =
      quantity !== null && unitCost !== null
        ? lineValue(unitCost, quantity)
        : inr(spec.amount ?? 500);
    return {
      index,
      kind,
      quantity,
      unitCost,
      taxableAmount,
      taxRateBasisPoints: context.chargesGst || context.reverseCharge ? (spec.rate ?? 1800) : 0,
      spec,
    };
  });
  const { taxes, breakup } = intraStateTax(priced);
  const lines: VendorBillLine[] = priced.map((p) => ({
    id: asId<'VendorBillLineId'>(
      `b0000000-0000-4000-8000-${(p.index + 1).toString(16).padStart(12, '0')}`,
    ),
    lineNo: p.index + 1,
    kind: p.kind,
    goodsReceiptLineId:
      p.kind === 'inventory'
        ? asId<'GoodsReceiptLineId'>(
            p.spec.receiptLineId ??
              `c0000000-0000-4000-8000-${(p.index + 1).toString(16).padStart(12, '0')}`,
          )
        : null,
    productId:
      p.kind === 'inventory' ? asId<'ProductId'>('d0000000-0000-4000-8000-000000000001') : null,
    variantId:
      p.kind === 'inventory' ? asId<'VariantId'>('d0000000-0000-4000-8000-000000000002') : null,
    expenseCategoryKey: p.kind === 'expense' ? (p.spec.categoryKey ?? 'utilities') : null,
    description: p.kind === 'inventory' ? 'Masala Chai 250g' : 'Electricity',
    hsnSac: null,
    quantity: p.quantity,
    unitCost: p.unitCost,
    taxRateBasisPoints: p.taxRateBasisPoints,
    cessBasisPoints: 0,
    supplyType: 'taxable',
    taxableAmount: p.taxableAmount,
    taxAmount: taxes[p.index] ?? Money.zero('INR'),
    debitedQuantity: p.quantity === null ? null : Quantity.zero(p.quantity.unit),
    debitedTaxable: Money.zero('INR'),
    debitedTax: Money.zero('INR'),
  }));
  const totals: DocumentTotals = documentTotals(lines, 'INR', context.reverseCharge);
  return {
    vendorId,
    vendorInvoiceNumber: 'INV-001',
    purchaseOrderId: null,
    billDate: FIXTURE_NOW,
    dueAt: new Date(FIXTURE_NOW.getTime() + 30 * 86_400_000),
    taxContext: context,
    currency: 'INR',
    lines,
    taxBreakup: breakup,
    totals,
    notes: null,
    attachmentFileId: null,
    ...overrides,
  };
}

/** A recorded bill (number set) built from `billContent`. */
export function aRecordedBill(
  content: VendorBillContent,
  overrides: Partial<VendorBillProps> = {},
): VendorBillProps {
  const zero = Money.zero('INR');
  return {
    ...content,
    id: asId<'VendorBillId'>('e0000000-0000-4000-8000-000000000001'),
    organizationId: FIXTURE_ORG,
    number: 'BILL/2026-27/0001',
    status: 'recorded',
    amountPaid: zero,
    amountDebited: zero,
    recordedAt: FIXTURE_NOW,
    voidedAt: null,
    voidReason: null,
    dueSoonRemindedAt: null,
    overdueRemindedAt: null,
    version: 1,
    createdAt: FIXTURE_NOW,
    updatedAt: FIXTURE_NOW,
    ...overrides,
  };
}

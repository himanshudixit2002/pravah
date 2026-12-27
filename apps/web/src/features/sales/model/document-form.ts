import { Money, UNIT_CODES, type MoneyJson, type UnitCode } from '@pravah/kernel';
import { z } from 'zod';
import { type DocumentLineInput, type DraftInvoiceInput } from './inputs';
import { type DiscountInput, type PricingLine } from './pricing';
import { type ProductOption } from './product-option';
import {
  SUPPLY_TYPES,
  type CommercialDocumentView,
  type DiscountView,
  type DocumentLineView,
  type InvoiceView,
} from './types';

/**
 * The document editor's form (invoices, proformas, quotations, sales orders): what the merchant
 * types, kept as strings while editing (quantities as decimals, money as minor units the way
 * `MoneyInput` reports them), and its translation to the sales module's draft input.
 */
export const DISCOUNT_KINDS = ['none', 'percent', 'flat'] as const;
export type DiscountKind = (typeof DISCOUNT_KINDS)[number];

const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;
const MINOR = /^\d{1,18}$/;
const QUANTITY = /^\d{1,9}(\.\d{1,3})?$/;
const HSN = /^(\d{4,8})?$/;

function discountIsValid(kind: DiscountKind, value: string): boolean {
  if (kind === 'none') return true;
  if (kind === 'percent') return PERCENT.test(value.trim()) && Number(value) <= 100;
  return MINOR.test(value.trim());
}

export const EditorLineSchema = z
  .object({
    key: z.string().min(1),
    variantId: z.uuid().nullable(),
    productId: z.uuid().nullable(),
    categoryId: z.uuid().nullable(),
    description: z.string().trim().max(500),
    hsnSac: z.string().trim().refine((value) => HSN.test(value), 'HSN_INVALID'),
    quantity: z.string().trim().refine((value) => QUANTITY.test(value) && Number(value) > 0, 'QUANTITY_INVALID'),
    unit: z.enum(UNIT_CODES),
    /** Minor units, or null while the price field is empty. */
    unitPrice: z.string().nullable(),
    priceIncludesTax: z.boolean(),
    discountKind: z.enum(DISCOUNT_KINDS),
    discountValue: z.string(),
    taxRateBasisPoints: z.number().int().min(0).max(10_000),
    cessBasisPoints: z.number().int().min(0).max(10_000),
    supplyType: z.enum(SUPPLY_TYPES),
  })
  .refine((line) => line.variantId !== null || line.description !== '', {
    message: 'LINE_NEEDS_DESCRIPTION',
    path: ['description'],
  })
  .refine((line) => line.unitPrice !== null && MINOR.test(line.unitPrice), {
    message: 'PRICE_REQUIRED',
    path: ['unitPrice'],
  })
  .refine((line) => discountIsValid(line.discountKind, line.discountValue), {
    message: 'DISCOUNT_INVALID',
    path: ['discountValue'],
  });
export type EditorLine = z.input<typeof EditorLineSchema>;

export const PickedCustomerSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  gstin: z.string().nullable(),
});

export const DocumentFormSchema = z
  .object({
    customer: PickedCustomerSchema.nullable(),
    placeOfSupplyStateCode: z.string().regex(/^\d{2}$/, 'PLACE_OF_SUPPLY_REQUIRED'),
    reverseCharge: z.boolean(),
    paymentTermsDays: z.string().trim().regex(/^\d{0,3}$/, 'FIELD_INVALID'),
    validUntil: z.string().trim(),
    lines: z.array(EditorLineSchema).min(1, 'LINES_REQUIRED').max(200),
    billDiscountKind: z.enum(DISCOUNT_KINDS),
    billDiscountValue: z.string(),
    notes: z.string().max(2000),
    terms: z.string().max(4000),
  })
  .refine((values) => discountIsValid(values.billDiscountKind, values.billDiscountValue), {
    message: 'DISCOUNT_INVALID',
    path: ['billDiscountValue'],
  });
export type DocumentFormValues = z.input<typeof DocumentFormSchema>;

/** Local keys for new lines (React keys and the preview's line ids), without randomness. */
export function lineKey(sequence: number): string {
  return `line-${sequence}`;
}

export function blankLine(key: string): EditorLine {
  return {
    key,
    variantId: null,
    productId: null,
    categoryId: null,
    description: '',
    hsnSac: '',
    quantity: '1',
    unit: 'pcs',
    unitPrice: null,
    priceIncludesTax: false,
    discountKind: 'none',
    discountValue: '',
    taxRateBasisPoints: 1800,
    cessBasisPoints: 0,
    supplyType: 'taxable',
  };
}

/** A picked product fills its line from the catalog snapshot (price, HSN, GST, unit). */
export function lineFromProduct(key: string, product: ProductOption, quantity = '1'): EditorLine {
  return {
    key,
    variantId: product.variantId,
    productId: product.productId,
    categoryId: product.categoryId,
    description: product.displayName,
    hsnSac: product.hsnSac ?? '',
    quantity,
    unit: product.unit,
    unitPrice: product.unitPrice.amount,
    priceIncludesTax: product.priceIncludesTax,
    discountKind: 'none',
    discountValue: '',
    taxRateBasisPoints: product.taxRateBasisPoints,
    cessBasisPoints: product.cessBasisPoints,
    supplyType: product.taxRateBasisPoints === 0 && product.cessBasisPoints === 0 ? 'nil_rated' : 'taxable',
  };
}

/** "12.5" (%) → 1250 basis points. */
export function percentToBasisPoints(text: string): number {
  const [whole = '0', fraction = ''] = text.trim().split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
}

export function basisPointsToPercent(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / 100);
  const fraction = basisPoints % 100;
  return fraction === 0 ? String(whole) : `${whole}.${String(fraction).padStart(2, '0').replace(/0$/, '')}`;
}

export function toDiscountInput(
  kind: DiscountKind,
  value: string,
  currency: string,
): DiscountInput | null {
  if (kind === 'none' || value.trim() === '') return null;
  if (kind === 'percent') {
    return PERCENT.test(value.trim())
      ? { kind: 'percent', basisPoints: percentToBasisPoints(value) }
      : null;
  }
  return MINOR.test(value.trim()) ? { kind: 'flat', amount: Money.of(BigInt(value), currency) } : null;
}

function toDiscountView(kind: DiscountKind, value: string, currency: string): DiscountView | null {
  const discount = toDiscountInput(kind, value, currency);
  if (discount === null) return null;
  return discount.kind === 'percent'
    ? discount
    : { kind: 'flat', amount: discount.amount.toJSON() };
}

/** The editor lines as the pricing model sees them (incomplete lines are left out of the totals). */
export function toPricingLines(lines: readonly EditorLine[], currency: string): PricingLine[] {
  return lines.flatMap((line) => {
    if (line.unitPrice === null || !MINOR.test(line.unitPrice)) return [];
    return [
      {
        key: line.key,
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: Money.of(BigInt(line.unitPrice), currency),
        priceIncludesTax: line.priceIncludesTax,
        discount: toDiscountInput(line.discountKind, line.discountValue, currency),
        taxRateBasisPoints: line.taxRateBasisPoints,
        cessBasisPoints: line.cessBasisPoints,
        supplyType: line.supplyType,
        hsnSac: line.hsnSac.trim() === '' ? null : line.hsnSac.trim(),
      },
    ];
  });
}

function toLineInput(line: EditorLine, currency: string): DocumentLineInput {
  const unitPrice: MoneyJson | undefined =
    line.unitPrice === null ? undefined : { amount: line.unitPrice, currency };
  return {
    ...(line.variantId ? { variantId: line.variantId } : {}),
    ...(line.productId ? { productId: line.productId } : {}),
    description: line.description.trim() === '' ? undefined : line.description.trim(),
    hsnSac: line.hsnSac.trim() === '' ? null : line.hsnSac.trim(),
    quantity: { value: line.quantity.trim(), unit: line.unit },
    ...(unitPrice ? { unitPrice } : {}),
    priceIncludesTax: line.priceIncludesTax,
    discount: toDiscountView(line.discountKind, line.discountValue, currency),
    taxRateBasisPoints: line.taxRateBasisPoints,
    cessBasisPoints: line.cessBasisPoints,
    supplyType: line.supplyType,
  };
}

const blankToNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

/** The sales module's draft input (invoice, proforma) for the form's values. */
export function toDraftInvoiceInput(values: DocumentFormValues, currency: string): DraftInvoiceInput {
  return {
    customerId: values.customer?.id ?? null,
    placeOfSupplyStateCode: values.placeOfSupplyStateCode,
    reverseCharge: values.reverseCharge,
    lines: values.lines.map((line) => toLineInput(line, currency)),
    billDiscount: toDiscountView(values.billDiscountKind, values.billDiscountValue, currency),
    notes: blankToNull(values.notes),
    terms: blankToNull(values.terms),
    paymentTermsDays: values.paymentTermsDays.trim() === '' ? null : Number(values.paymentTermsDays),
  };
}

/** Quotations and sales orders carry the same content without payment terms. */
export function toDocumentContentInput(values: DocumentFormValues, currency: string) {
  const { paymentTermsDays: _terms, ...content } = toDraftInvoiceInput(values, currency);
  return content;
}

function editorLineFromView(line: DocumentLineView): EditorLine {
  const discount = line.discount;
  return {
    key: line.id,
    variantId: line.variantId,
    productId: line.productId,
    categoryId: line.categoryId,
    description: line.description,
    hsnSac: line.hsnSac ?? '',
    quantity: line.quantity.value,
    unit: line.quantity.unit,
    unitPrice: line.unitPrice.amount,
    priceIncludesTax: line.priceIncludesTax,
    discountKind: discount === null ? 'none' : discount.kind,
    discountValue:
      discount === null
        ? ''
        : discount.kind === 'percent'
          ? basisPointsToPercent(discount.basisPoints)
          : discount.amount.amount,
    taxRateBasisPoints: line.taxRateBasisPoints,
    cessBasisPoints: line.cessBasisPoints,
    supplyType: line.supplyType,
  };
}

export interface EditorDefaults {
  readonly placeOfSupplyStateCode: string;
  readonly paymentTermsDays: number | null;
  readonly terms: string | null;
}

export function emptyDocumentForm(defaults: EditorDefaults): DocumentFormValues {
  return {
    customer: null,
    placeOfSupplyStateCode: defaults.placeOfSupplyStateCode,
    reverseCharge: false,
    paymentTermsDays: defaults.paymentTermsDays === null ? '' : String(defaults.paymentTermsDays),
    validUntil: '',
    lines: [blankLine(lineKey(1))],
    billDiscountKind: 'none',
    billDiscountValue: '',
    notes: '',
    terms: defaults.terms ?? '',
  };
}

/** An existing draft (or a quotation / sales order) opened in the editor. */
export function documentFormFromView(
  document: InvoiceView | CommercialDocumentView,
  customer: DocumentFormValues['customer'],
): DocumentFormValues {
  const bill = document.billDiscount;
  return {
    customer,
    placeOfSupplyStateCode: document.placeOfSupplyStateCode,
    reverseCharge: document.reverseCharge,
    paymentTermsDays:
      'paymentTermsDays' in document && document.paymentTermsDays !== null
        ? String(document.paymentTermsDays)
        : '',
    validUntil: 'validUntil' in document && typeof document.validUntil === 'string' ? document.validUntil : '',
    lines: document.lines.map(editorLineFromView),
    billDiscountKind: bill === null ? 'none' : bill.kind,
    billDiscountValue:
      bill === null
        ? ''
        : bill.kind === 'percent'
          ? basisPointsToPercent(bill.basisPoints)
          : bill.amount.amount,
    notes: document.notes ?? '',
    terms: document.terms ?? '',
  };
}

/** Units the line editor offers, in the kernel's order. */
export const LINE_UNITS: readonly UnitCode[] = UNIT_CODES;

import { asId } from '@pravah/kernel';
import { z } from 'zod';
import { isoDate } from '../../domain/dates';
import { type GoodsReceiptProps } from '../../domain/goods-receipt';
import { type PurchaseOrderProps } from '../../domain/purchase-order';
import { PURCHASE_ORDER_STATUSES } from '../../domain/types';
import {
  Big,
  BreakupJson,
  DateOnly,
  Timestamp,
  Unit,
  Uuid,
  breakupJson,
  instant,
  instantOrNull,
  iso,
  isoOrNull,
  minor,
  money,
  quantity,
  toBreakup,
  totalsOf,
} from './rows-common';

export const OrderLineRowSchema = z.object({
  id: Uuid,
  line_no: z.number().int(),
  product_id: Uuid,
  variant_id: Uuid,
  description: z.string(),
  hsn_sac: z.string().nullable(),
  unit: Unit,
  quantity_scaled: Big,
  unit_cost_minor: Big,
  currency: z.string().length(3),
  tax_rate_bp: z.number().int(),
  cess_bp: z.number().int(),
  taxable_minor: Big,
  tax_minor: Big,
  received_scaled: Big,
});

export const OrderRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  number: z.string(),
  vendor_id: Uuid,
  location_id: Uuid.nullable(),
  status: z.enum(PURCHASE_ORDER_STATUSES),
  ordered_at: Timestamp,
  expected_at: Timestamp.nullable(),
  currency: z.string().length(3),
  notes: z.string().nullable(),
  subtotal_minor: Big,
  tax_total_minor: Big,
  total_minor: Big,
  tax_breakup: BreakupJson,
  sent_at: Timestamp.nullable(),
  closed_at: Timestamp.nullable(),
  cancelled_at: Timestamp.nullable(),
  cancel_reason: z.string().nullable(),
  version: z.number().int(),
  created_at: Timestamp,
  updated_at: Timestamp,
  lines: z.array(OrderLineRowSchema),
});
export type OrderRow = z.output<typeof OrderRowSchema>;

export function toPurchaseOrder(row: OrderRow): PurchaseOrderProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    number: row.number,
    vendorId: asId(row.vendor_id),
    locationId: row.location_id === null ? null : asId(row.location_id),
    status: row.status,
    orderedAt: instant(row.ordered_at),
    expectedAt: instantOrNull(row.expected_at),
    currency: row.currency,
    notes: row.notes,
    lines: [...row.lines]
      .sort((a, b) => a.line_no - b.line_no)
      .map((l) => ({
        id: asId(l.id),
        lineNo: l.line_no,
        productId: asId(l.product_id),
        variantId: asId(l.variant_id),
        description: l.description,
        hsnSac: l.hsn_sac,
        quantity: quantity(l.quantity_scaled, l.unit),
        unitCost: money(l.unit_cost_minor, l.currency),
        taxRateBasisPoints: l.tax_rate_bp,
        cessBasisPoints: l.cess_bp,
        taxableAmount: money(l.taxable_minor, l.currency),
        taxAmount: money(l.tax_minor, l.currency),
        receivedQuantity: quantity(l.received_scaled, l.unit),
      })),
    taxBreakup: toBreakup(row.tax_breakup),
    totals: totalsOf(row.subtotal_minor, row.tax_total_minor, row.total_minor, row.currency),
    sentAt: instantOrNull(row.sent_at),
    closedAt: instantOrNull(row.closed_at),
    cancelledAt: instantOrNull(row.cancelled_at),
    cancelReason: row.cancel_reason,
    version: row.version,
    createdAt: instant(row.created_at),
    updatedAt: instant(row.updated_at),
  };
}

/** `p_order` of `purchasing_save_purchase_order`. */
export function orderPayload(o: PurchaseOrderProps): Record<string, unknown> {
  return {
    id: o.id,
    vendorId: o.vendorId,
    locationId: o.locationId,
    status: o.status,
    orderedAt: iso(o.orderedAt),
    expectedAt: isoOrNull(o.expectedAt),
    currency: o.currency,
    notes: o.notes,
    cancelReason: o.cancelReason,
    subtotalMinor: minor(o.totals.subtotal),
    taxTotalMinor: minor(o.totals.taxTotal),
    taxBreakup: breakupJson(o.taxBreakup),
    lines: o.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      productId: l.productId,
      variantId: l.variantId,
      description: l.description,
      hsnSac: l.hsnSac,
      unit: l.quantity.unit,
      quantityScaled: l.quantity.scaled.toString(),
      unitCostMinor: minor(l.unitCost),
      taxRateBasisPoints: l.taxRateBasisPoints,
      cessBasisPoints: l.cessBasisPoints,
      taxableMinor: minor(l.taxableAmount),
      taxMinor: minor(l.taxAmount),
    })),
  };
}

export const ReceiptLineRowSchema = z.object({
  id: Uuid,
  line_no: z.number().int(),
  purchase_order_line_id: Uuid.nullable(),
  product_id: Uuid,
  variant_id: Uuid,
  description: z.string(),
  hsn_sac: z.string().nullable(),
  unit: Unit,
  quantity_scaled: Big,
  unit_cost_minor: Big,
  currency: z.string().length(3),
  value_minor: Big,
  batch_number: z.string().nullable(),
  expiry_date: DateOnly.nullable(),
  manufactured_date: DateOnly.nullable(),
  billed_scaled: Big,
  returned_scaled: Big,
});
export type ReceiptLineRow = z.output<typeof ReceiptLineRowSchema>;

export const ReceiptRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  number: z.string(),
  vendor_id: Uuid,
  purchase_order_id: Uuid.nullable(),
  location_id: Uuid,
  received_at: Timestamp,
  vendor_reference: z.string().nullable(),
  notes: z.string().nullable(),
  currency: z.string().length(3),
  total_value_minor: Big,
  created_at: Timestamp,
  lines: z.array(ReceiptLineRowSchema),
});
export type ReceiptRow = z.output<typeof ReceiptRowSchema>;

export function toReceiptLine(l: ReceiptLineRow): GoodsReceiptProps['lines'][number] {
  return {
    id: asId(l.id),
    lineNo: l.line_no,
    purchaseOrderLineId: l.purchase_order_line_id === null ? null : asId(l.purchase_order_line_id),
    productId: asId(l.product_id),
    variantId: asId(l.variant_id),
    description: l.description,
    hsnSac: l.hsn_sac,
    quantity: quantity(l.quantity_scaled, l.unit),
    unitCost: money(l.unit_cost_minor, l.currency),
    value: money(l.value_minor, l.currency),
    batch:
      l.batch_number === null
        ? null
        : {
            batchNumber: l.batch_number,
            expiryDate: l.expiry_date === null ? null : isoDate(l.expiry_date),
            manufacturedDate: l.manufactured_date === null ? null : isoDate(l.manufactured_date),
          },
    billedQuantity: quantity(l.billed_scaled, l.unit),
    returnedQuantity: quantity(l.returned_scaled, l.unit),
  };
}

export function toReceipt(row: ReceiptRow): GoodsReceiptProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    number: row.number,
    vendorId: asId(row.vendor_id),
    purchaseOrderId: row.purchase_order_id === null ? null : asId(row.purchase_order_id),
    locationId: asId(row.location_id),
    receivedAt: instant(row.received_at),
    vendorReference: row.vendor_reference,
    notes: row.notes,
    currency: row.currency,
    lines: [...row.lines].sort((a, b) => a.line_no - b.line_no).map(toReceiptLine),
    totalValue: money(row.total_value_minor, row.currency),
    createdAt: instant(row.created_at),
  };
}

/** `p_receipt` of `purchasing_receive_goods`. */
export function receiptPayload(r: GoodsReceiptProps): Record<string, unknown> {
  return {
    id: r.id,
    vendorId: r.vendorId,
    purchaseOrderId: r.purchaseOrderId,
    locationId: r.locationId,
    receivedAt: iso(r.receivedAt),
    vendorReference: r.vendorReference,
    notes: r.notes,
    currency: r.currency,
    lines: r.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      purchaseOrderLineId: l.purchaseOrderLineId,
      productId: l.productId,
      variantId: l.variantId,
      description: l.description,
      hsnSac: l.hsnSac,
      unit: l.quantity.unit,
      quantityScaled: l.quantity.scaled.toString(),
      unitCostMinor: minor(l.unitCost),
      batch: l.batch === null ? null : { ...l.batch },
    })),
  };
}

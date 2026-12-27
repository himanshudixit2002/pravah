import { Money, Quantity, asId } from '@pravah/kernel';
import { type z } from 'zod';
import { type CatalogItem } from '../../domain/order-draft';
import { Order, type OrderLine } from '../../domain/order';
import { type LineSnapshot } from '../../domain/pricing';
import { ReturnRequest } from '../../domain/return-request';
import { type OrderSettings } from '../../domain/settings';
import { type StorefrontOrdering } from '../../domain/storefront';
import { type HistoryEntry } from '../../domain/timeline';
import {
  type CatalogItemRow,
  type HistoryRow,
  type OrderRowType,
  type ReturnRow,
  type SettingsRow,
  type SnapshotRow,
  type StorefrontRow,
} from './rows';

const date = (iso: string | null): Date | null => (iso === null ? null : new Date(iso));

export function toLineSnapshot(row: z.output<typeof SnapshotRow>): LineSnapshot {
  const money = (minor: bigint) => Money.of(minor, row.currency);
  return {
    productId: asId(row.productId),
    variantId: asId(row.variantId),
    name: row.name,
    variantName: row.variantName,
    sku: row.sku,
    hsnSac: row.hsnSac,
    unit: row.unit,
    taxRateBasisPoints: row.taxRateBasisPoints,
    cessBasisPoints: row.cessBasisPoints,
    isTaxInclusive: row.isTaxInclusive,
    sellingPrice: money(row.sellingMinor),
    mrp: row.mrpMinor === null ? null : money(row.mrpMinor),
    wholesaleTiers: row.wholesaleTiers.map((t) => ({
      minQuantity: t.minQty,
      price: money(t.priceMinor),
    })),
    categoryId: row.categoryId === null ? null : asId(row.categoryId),
    categoryPath: row.categoryPath,
  };
}

/** `app.orders_json` → the aggregate (the OTP hash never comes back). */
export function toOrder(row: OrderRowType): Order {
  const money = (minor: bigint) => Money.of(minor, row.currency);
  const f = row.fulfilment;
  const lines: OrderLine[] = row.lines.map((l) => ({
    id: asId(l.id),
    lineNo: l.lineNo,
    snapshot: toLineSnapshot(l.snapshot),
    quantity: Quantity.fromScaled(l.quantityScaled, l.unit),
    unitPrice: money(l.unitPriceMinor),
    discount: money(l.discountMinor),
    taxableAmount: money(l.taxableMinor),
    taxAmount: money(l.taxMinor),
    total: money(l.totalMinor),
  }));
  return Order.rehydrate({
    id: asId(row.id),
    organizationId: asId(row.organizationId),
    branchId: row.branchId === null ? null : asId(row.branchId),
    number: row.number,
    customerId: asId(row.customerId),
    userId: asId(row.userId),
    status: row.status,
    paymentMode: row.paymentMode,
    paymentStatus: row.paymentStatus,
    fulfilment: {
      method: f.method,
      assigneeUserId: f.assigneeUserId === null ? null : asId(f.assigneeUserId),
      courierName: f.courierName,
      trackingNumber: f.trackingNumber,
      trackingUrl: f.trackingUrl,
      dispatchedAt: date(f.dispatchedAt),
      proof:
        f.proof === null
          ? null
          : {
              type: f.proof.type,
              fileId: f.proof.fileId === null ? null : asId(f.proof.fileId),
              capturedAt: new Date(f.proof.capturedAt),
              capturedBy: f.proof.capturedBy === null ? null : asId(f.proof.capturedBy),
            },
      otp:
        f.otp === null
          ? null
          : {
              issuedAt: new Date(f.otp.issuedAt ?? f.otp.expiresAt),
              expiresAt: new Date(f.otp.expiresAt),
              attempts: f.otp.attempts,
              maxAttempts: f.otp.maxAttempts,
            },
    },
    deliveryAddress: row.deliveryAddress,
    deliverySlot: row.deliverySlot,
    lines,
    totals: {
      subtotal: money(row.subtotalMinor),
      discount: money(row.discountMinor),
      tax: money(row.taxMinor),
      deliveryFee: money(row.deliveryFeeMinor),
      total: money(row.totalMinor),
    },
    currency: row.currency,
    refunded: money(row.refundedMinor),
    invoiceId: row.invoiceId === null ? null : asId(row.invoiceId),
    paymentId: row.paymentId === null ? null : asId(row.paymentId),
    stockIssuedBy: row.stockIssuedBy,
    notes: row.notes,
    cancelReason: row.cancelReason,
    cancelledBy: row.cancelledBy,
    returnWindowDays: row.returnWindowDays,
    timestamps: {
      placedAt: new Date(row.placedAt),
      confirmedAt: date(row.confirmedAt),
      packedAt: date(row.packedAt),
      shippedAt: date(row.shippedAt),
      outForDeliveryAt: date(row.outForDeliveryAt),
      deliveredAt: date(row.deliveredAt),
      cancelledAt: date(row.cancelledAt),
      returnedAt: date(row.returnedAt),
    },
    version: row.version,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  });
}

export function toHistoryEntry(row: z.output<typeof HistoryRow>): HistoryEntry {
  return {
    id: asId(row.id),
    orderId: asId(row.orderId),
    organizationId: asId(row.organizationId),
    kind: row.kind,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    note: row.note,
    visibility: row.visibility,
    actorKind: row.actorKind,
    actorId: row.actorId === null ? null : asId(row.actorId),
    at: new Date(row.at),
    meta: row.meta,
  };
}

export function toReturnRequest(row: z.output<typeof ReturnRow>): ReturnRequest {
  return ReturnRequest.rehydrate({
    id: asId(row.id),
    organizationId: asId(row.organizationId),
    orderId: asId(row.orderId),
    customerId: asId(row.customerId),
    status: row.status,
    reason: row.reason,
    lines: row.lines.map((l) => ({
      orderLineId: asId(l.orderLineId),
      quantity: Quantity.fromScaled(l.quantityScaled, l.unit),
      amount: Money.of(l.amountMinor, row.currency),
    })),
    refundAmount: Money.of(row.refundMinor, row.currency),
    refundRoute: row.refundRoute,
    creditNoteId: row.creditNoteId === null ? null : asId(row.creditNoteId),
    refundId: row.refundId === null ? null : asId(row.refundId),
    decisionNote: row.decisionNote,
    requestedBy: asId(row.requestedBy),
    decidedBy: row.decidedBy === null ? null : asId(row.decidedBy),
    requestedAt: new Date(row.requestedAt),
    decidedAt: date(row.decidedAt),
    completedAt: date(row.completedAt),
    version: row.version,
  });
}

export function toSettings(row: z.output<typeof SettingsRow>): OrderSettings {
  return {
    organizationId: asId(row.organizationId),
    returnWindowDays: row.returnWindowDays,
    defaultDeliveryMethod: row.defaultDeliveryMethod,
    requireDeliveryProof: row.requireDeliveryProof,
    deliveryOtp: row.deliveryOtp,
    otpTtlMinutes: row.otpTtlMinutes,
    deliveryRadiusKm: row.deliveryRadiusKm,
    autoCancelUnpaidMinutes: row.autoCancelUnpaidMinutes,
    slots: row.slots,
    version: row.version,
  };
}

/** Settings → the camelCase document `orders_save_settings` takes. */
export function settingsJson(settings: OrderSettings): Record<string, unknown> {
  return {
    returnWindowDays: settings.returnWindowDays,
    defaultDeliveryMethod: settings.defaultDeliveryMethod,
    requireDeliveryProof: settings.requireDeliveryProof,
    deliveryOtp: settings.deliveryOtp,
    otpTtlMinutes: settings.otpTtlMinutes,
    deliveryRadiusKm: settings.deliveryRadiusKm,
    autoCancelUnpaidMinutes: settings.autoCancelUnpaidMinutes,
    slots: settings.slots,
  };
}

export function toStorefront(row: z.output<typeof StorefrontRow>): StorefrontOrdering {
  const money = (minor: bigint) => Money.of(minor, row.currency);
  return {
    organizationId: asId(row.organizationId),
    organizationName: row.organizationName,
    acceptingOrders: row.acceptingOrders,
    orderingMode: row.orderingMode,
    pickup: row.pickup,
    homeDelivery: row.homeDelivery,
    charges: {
      deliveryFee: money(row.deliveryFeeMinor),
      minimumOrder: money(row.minimumOrderMinor),
      freeDeliveryAbove:
        row.freeDeliveryAboveMinor === null ? null : money(row.freeDeliveryAboveMinor),
    },
    serviceAreas: row.serviceAreas,
    location: row.location,
    timezone: row.timezone,
    currency: row.currency,
  };
}

export function toCatalogItem(row: z.output<typeof CatalogItemRow>): CatalogItem {
  return { snapshot: toLineSnapshot(row.snapshot), available: row.available, tracked: row.tracked };
}

import { type Money, type Quantity } from '@pravah/kernel';
import { type MoneyDto } from '../contracts/common';
import {
  type CustomerOrderDto,
  type OrderDto,
  type OrderLineDto,
  type ReturnRequestDto,
  type TimelineEntryDto,
} from '../contracts/order-dto';
import { type OrderSettingsDto } from '../contracts/settings';
import { type Fulfilment } from '../domain/fulfilment';
import { type Order, type OrderLine } from '../domain/order';
import { type CustomerOrderRow } from '../domain/ports';
import { type ReturnRequest } from '../domain/return-request';
import { type OrderSettings } from '../domain/settings';
import { type HistoryEntry } from '../domain/timeline';

export function moneyDto(money: Money): MoneyDto {
  return money.toJSON();
}

const iso = (date: Date | null): string | null => (date === null ? null : date.toISOString());

function quantityDto(quantity: Quantity): { quantity: string; quantityScaled: string } {
  return { quantity: quantity.toDecimalString(), quantityScaled: quantity.scaled.toString() };
}

export function toLineDto(line: OrderLine): OrderLineDto {
  const s = line.snapshot;
  return {
    id: line.id,
    lineNo: line.lineNo,
    productId: s.productId,
    variantId: s.variantId,
    name: s.name,
    variantName: s.variantName,
    sku: s.sku,
    hsnSac: s.hsnSac,
    unit: s.unit,
    ...quantityDto(line.quantity),
    unitPrice: moneyDto(line.unitPrice),
    discount: moneyDto(line.discount),
    taxableAmount: moneyDto(line.taxableAmount),
    taxAmount: moneyDto(line.taxAmount),
    total: moneyDto(line.total),
    taxRateBasisPoints: s.taxRateBasisPoints,
    cessBasisPoints: s.cessBasisPoints,
    isTaxInclusive: s.isTaxInclusive,
  };
}

function fulfilmentDto(f: Fulfilment, audience: 'business' | 'customer'): OrderDto['fulfilment'] {
  return {
    method: f.method,
    assigneeUserId: audience === 'business' ? f.assigneeUserId : null,
    courierName: f.courierName,
    trackingNumber: f.trackingNumber,
    trackingUrl: f.trackingUrl,
    dispatchedAt: iso(f.dispatchedAt),
    proof:
      f.proof === null
        ? null
        : {
            type: f.proof.type,
            fileId: f.proof.fileId,
            capturedAt: f.proof.capturedAt.toISOString(),
          },
    otp:
      f.otp === null || f.proof !== null
        ? null
        : {
            expiresAt: f.otp.expiresAt.toISOString(),
            attemptsLeft: Math.max(f.otp.maxAttempts - f.otp.attempts, 0),
          },
  };
}

export function toOrderDto(order: Order, audience: 'business' | 'customer' = 'business'): OrderDto {
  const p = order.props;
  const t = p.timestamps;
  return {
    id: p.id,
    organizationId: p.organizationId,
    branchId: p.branchId,
    number: p.number,
    customerId: p.customerId,
    status: p.status,
    paymentMode: p.paymentMode,
    paymentStatus: p.paymentStatus,
    fulfilment: fulfilmentDto(p.fulfilment, audience),
    deliveryAddress: p.deliveryAddress,
    deliverySlot: p.deliverySlot,
    lines: p.lines.map(toLineDto),
    subtotal: moneyDto(p.totals.subtotal),
    discount: moneyDto(p.totals.discount),
    tax: moneyDto(p.totals.tax),
    deliveryFee: moneyDto(p.totals.deliveryFee),
    total: moneyDto(p.totals.total),
    refunded: moneyDto(p.refunded),
    invoiceId: p.invoiceId,
    paymentId: p.paymentId,
    notes: p.notes,
    cancelReason: p.cancelReason,
    cancelledBy: p.cancelledBy,
    returnWindowDays: p.returnWindowDays,
    returnDeadline: iso(order.returnDeadline()),
    timestamps: {
      placedAt: t.placedAt.toISOString(),
      confirmedAt: iso(t.confirmedAt),
      packedAt: iso(t.packedAt),
      shippedAt: iso(t.shippedAt),
      outForDeliveryAt: iso(t.outForDeliveryAt),
      deliveredAt: iso(t.deliveredAt),
      cancelledAt: iso(t.cancelledAt),
      returnedAt: iso(t.returnedAt),
    },
    version: p.version,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function toCustomerOrderDto(row: CustomerOrderRow): CustomerOrderDto {
  return {
    ...toOrderDto(row.order, 'customer'),
    businessName: row.businessName,
    businessSlug: row.businessSlug,
  };
}

export function toTimelineEntryDto(entry: HistoryEntry): TimelineEntryDto {
  return {
    id: entry.id,
    kind: entry.kind,
    fromStatus: entry.fromStatus,
    toStatus: entry.toStatus,
    note: entry.note,
    visibility: entry.visibility,
    actorKind: entry.actorKind,
    at: entry.at.toISOString(),
    meta: { ...entry.meta },
  };
}

export function toReturnDto(request: ReturnRequest): ReturnRequestDto {
  const p = request.props;
  return {
    id: p.id,
    orderId: p.orderId,
    organizationId: p.organizationId,
    status: p.status,
    reason: p.reason,
    lines: p.lines.map((l) => ({
      orderLineId: l.orderLineId,
      ...quantityDto(l.quantity),
      amount: moneyDto(l.amount),
    })),
    refundAmount: moneyDto(p.refundAmount),
    refundRoute: p.refundRoute,
    creditNoteId: p.creditNoteId,
    refundId: p.refundId,
    decisionNote: p.decisionNote,
    requestedAt: p.requestedAt.toISOString(),
    decidedAt: iso(p.decidedAt),
    completedAt: iso(p.completedAt),
    version: p.version,
  };
}

export function toSettingsDto(settings: OrderSettings): OrderSettingsDto {
  return {
    organizationId: settings.organizationId,
    returnWindowDays: settings.returnWindowDays,
    defaultDeliveryMethod: settings.defaultDeliveryMethod,
    requireDeliveryProof: settings.requireDeliveryProof,
    deliveryOtp: settings.deliveryOtp,
    otpTtlMinutes: settings.otpTtlMinutes,
    deliveryRadiusKm: settings.deliveryRadiusKm,
    autoCancelUnpaidMinutes: settings.autoCancelUnpaidMinutes,
    slots: {
      ...settings.slots,
      weekly: {
        mon: [...settings.slots.weekly.mon],
        tue: [...settings.slots.weekly.tue],
        wed: [...settings.slots.weekly.wed],
        thu: [...settings.slots.weekly.thu],
        fri: [...settings.slots.weekly.fri],
        sat: [...settings.slots.weekly.sat],
        sun: [...settings.slots.weekly.sun],
      },
    },
    version: settings.version,
  };
}

import { type Money, type Page } from '@pravah/kernel';
import {
  type AutopayDto,
  type CheckoutDescriptorDto,
  type GatewayAccountDto,
  type MismatchDto,
  type PaymentDto,
  type PaymentLinkDto,
  type ReconciliationRunDto,
  type RefundDto,
  type SettlementDto,
  type TransferDto,
  type WebhookEventDto,
} from '../contracts/dtos';
import { type MoneyDto } from '../contracts/common';
import { type CheckoutDescriptor } from '../domain/checkout';
import { type GatewayAccount } from '../domain/gateway-account';
import { type GatewaySubscription } from '../domain/gateway-subscription';
import { type Payment } from '../domain/payment';
import { type PaymentLink } from '../domain/payment-link';
import { type ReconciliationMismatch, type ReconciliationRun } from '../domain/reconciliation';
import { type RefundProps } from '../domain/refund';
import { type Settlement } from '../domain/settlement';
import { type Transfer } from '../domain/transfer';
import { type WebhookEventRecord } from '../domain/webhook-event';

export function moneyDto(money: Money): MoneyDto {
  return { amount: money.amount.toString(), currency: money.currency.code };
}

function iso(date: Date | null): string | null {
  return date === null ? null : date.toISOString();
}

export function toRefundDto(refund: RefundProps): RefundDto {
  return {
    id: refund.id,
    paymentId: refund.paymentId,
    gatewayRefundId: refund.gatewayRefundId,
    amount: moneyDto(refund.amount),
    status: refund.status,
    reason: refund.reason,
    failureReason: refund.failureReason,
    createdAt: refund.createdAt.toISOString(),
    processedAt: iso(refund.processedAt),
  };
}

export function toPaymentDto(payment: Payment): PaymentDto {
  const p = payment.props;
  return {
    id: p.id,
    organizationId: p.organizationId,
    flow: p.flow,
    referenceType: p.referenceType,
    referenceId: p.referenceId,
    customerId: p.customerId,
    provider: p.provider,
    collectionMode: p.collectionMode,
    gatewayOrderId: p.gatewayOrderId,
    gatewayPaymentId: p.gatewayPaymentId,
    status: p.status,
    amount: moneyDto(p.amount),
    refunded: moneyDto(payment.refunded()),
    refundable: moneyDto(payment.refundable()),
    fee: p.fee === null ? null : moneyDto(p.fee),
    tax: p.tax === null ? null : moneyDto(p.tax),
    method: p.method,
    description: p.description,
    failureReason: p.failureReason,
    capturedAt: iso(p.capturedAt),
    failedAt: iso(p.failedAt),
    refunds: [...p.refunds]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(toRefundDto),
    version: p.version,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function toCheckoutDto(descriptor: CheckoutDescriptor): CheckoutDescriptorDto {
  return {
    provider: descriptor.provider,
    keyId: descriptor.keyId,
    orderId: descriptor.orderId,
    amount: moneyDto(descriptor.amount),
    currency: descriptor.amount.currency.code,
    name: descriptor.name,
    description: descriptor.description,
    prefill: { ...descriptor.prefill },
    notes: { ...descriptor.notes },
    themeColor: descriptor.themeColor,
  };
}

export function toLinkDto(link: PaymentLink): PaymentLinkDto {
  return {
    id: link.id,
    organizationId: link.organizationId,
    invoiceId: link.invoiceId,
    paymentId: link.paymentId,
    provider: link.provider,
    gatewayLinkId: link.gatewayLinkId,
    shortUrl: link.shortUrl,
    amount: moneyDto(link.amount),
    status: link.status,
    expiresAt: iso(link.expiresAt),
    paidAt: iso(link.paidAt),
    cancelledAt: iso(link.cancelledAt),
    createdAt: link.createdAt.toISOString(),
  };
}

/** Never exposes the credentials reference: only whether the business collects on its own account. */
export function toAccountDto(account: GatewayAccount): GatewayAccountDto {
  return {
    organizationId: account.organizationId,
    provider: account.provider,
    mode: account.mode,
    status: account.status,
    linkedAccountId: account.linkedAccountId,
    connected: account.mode === 'connected',
    bankDetails: account.bankDetailsMasked === null ? null : { ...account.bankDetailsMasked },
    upiVpa: account.upiVpa,
    payeeName: account.payeeName,
    rejectionReason: account.rejectionReason,
    activatedAt: iso(account.activatedAt),
    version: account.version,
    updatedAt: account.updatedAt.toISOString(),
  };
}

export function toTransferDto(transfer: Transfer): TransferDto {
  return {
    id: transfer.id,
    paymentId: transfer.paymentId,
    linkedAccountId: transfer.linkedAccountId,
    gatewayTransferId: transfer.gatewayTransferId,
    amount: moneyDto(transfer.amount),
    platformFee: moneyDto(transfer.platformFee),
    status: transfer.status,
    processedAt: iso(transfer.processedAt),
    failureReason: transfer.failureReason,
  };
}

export function toAutopayDto(subscription: GatewaySubscription): AutopayDto {
  return {
    id: subscription.id,
    organizationId: subscription.organizationId,
    billingSubscriptionId: subscription.billingSubscriptionId,
    gatewaySubscriptionId: subscription.gatewaySubscriptionId,
    amount: moneyDto(subscription.amount),
    status: subscription.status,
    shortUrl: subscription.shortUrl,
    currentEnd: iso(subscription.currentEnd),
    cancelledAt: iso(subscription.cancelledAt),
  };
}

export function toRunDto(run: ReconciliationRun): ReconciliationRunDto {
  return {
    id: run.id,
    runDate: run.runDate,
    provider: run.provider,
    status: run.status,
    gatewayCount: run.gatewayCount,
    ledgerCount: run.ledgerCount,
    gatewayTotal: moneyDto(run.gatewayTotal),
    ledgerTotal: moneyDto(run.ledgerTotal),
    mismatches: run.mismatchCount,
    error: run.error,
    startedAt: run.startedAt.toISOString(),
    finishedAt: iso(run.finishedAt),
  };
}

export function toMismatchDto(mismatch: ReconciliationMismatch): MismatchDto {
  return {
    id: mismatch.id,
    runId: mismatch.runId,
    organizationId: mismatch.organizationId,
    kind: mismatch.kind,
    gatewayPaymentId: mismatch.gatewayPaymentId,
    paymentId: mismatch.paymentId,
    gatewayAmount: mismatch.gatewayAmount === null ? null : moneyDto(mismatch.gatewayAmount),
    ledgerAmount: mismatch.ledgerAmount === null ? null : moneyDto(mismatch.ledgerAmount),
    details: { ...mismatch.details },
    createdAt: mismatch.createdAt.toISOString(),
  };
}

export function toWebhookEventDto(record: WebhookEventRecord): WebhookEventDto {
  return {
    id: record.id,
    provider: record.provider,
    providerEventId: record.providerEventId,
    eventType: record.eventType,
    payload: record.payload,
    signatureValid: record.signatureValid,
    status: record.status,
    attempts: record.attempts,
    organizationId: record.organizationId,
    paymentId: record.paymentId,
    receivedAt: record.receivedAt.toISOString(),
    processedAt: iso(record.processedAt),
    processingError: record.processingError,
  };
}

export function toSettlementDto(settlement: Settlement): SettlementDto {
  return {
    id: settlement.id,
    organizationId: settlement.organizationId,
    provider: settlement.provider,
    providerSettlementId: settlement.providerSettlementId,
    amount: moneyDto(settlement.amount),
    fees: moneyDto(settlement.fees),
    tax: moneyDto(settlement.tax),
    status: settlement.status,
    utr: settlement.utr,
    settledAt: settlement.settledAt.toISOString(),
    paymentCount: settlement.gatewayPaymentIds.length,
  };
}

export function toPageDto<T, D>(
  page: Page<T>,
  map: (item: T) => D,
): { items: D[]; nextCursor: string | null } {
  return { items: page.items.map(map), nextCursor: page.nextCursor };
}

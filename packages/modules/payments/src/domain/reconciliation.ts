import { Money, type OrganizationId } from '@pravah/kernel';
import {
  SALES_RECORDING_GRACE_MS,
  type GatewayProvider,
  type MismatchKind,
  type PaymentFlow,
  type PaymentReferenceType,
  type ReconciliationRunStatus,
} from './constants';
import { type GatewayPayment } from './gateway';
import { type PaymentId, type ReconciliationMismatchId, type ReconciliationRunId } from './ids';

/** One captured payment as our records see it, with whether sales recorded it as a receipt. */
export interface LedgerEntry {
  readonly paymentId: PaymentId;
  readonly organizationId: OrganizationId;
  readonly gatewayPaymentId: string;
  readonly amount: Money;
  readonly flow: PaymentFlow;
  readonly referenceType: PaymentReferenceType;
  readonly capturedAt: Date;
  /** Sales `payment_records` has a row for it; null when the sales ledger is not available. */
  readonly recordedInSales: boolean | null;
}

export interface MismatchDraft {
  readonly kind: MismatchKind;
  readonly organizationId: OrganizationId | null;
  readonly gatewayPaymentId: string | null;
  readonly paymentId: PaymentId | null;
  readonly gatewayAmount: Money | null;
  readonly ledgerAmount: Money | null;
  readonly details: Readonly<Record<string, string>>;
}

export interface ReconciliationMismatch extends MismatchDraft {
  readonly id: ReconciliationMismatchId;
  readonly runId: ReconciliationRunId;
  readonly createdAt: Date;
}

export interface ReconciliationSummary {
  readonly gatewayCount: number;
  readonly ledgerCount: number;
  readonly gatewayTotal: Money;
  readonly ledgerTotal: Money;
  readonly mismatches: readonly MismatchDraft[];
}

export interface ReconciliationRun {
  readonly id: ReconciliationRunId;
  readonly runDate: string;
  readonly provider: GatewayProvider;
  readonly status: ReconciliationRunStatus;
  readonly gatewayCount: number;
  readonly ledgerCount: number;
  readonly gatewayTotal: Money;
  readonly ledgerTotal: Money;
  readonly mismatchCount: number;
  readonly error: string | null;
  readonly startedAt: Date;
  readonly finishedAt: Date | null;
}

/** Gateway statuses in which money reached the platform (later refunds do not undo the capture). */
function moneyMoved(payment: GatewayPayment): boolean {
  return payment.status === 'captured' || payment.status === 'refunded';
}

/**
 * Compares one day of gateway payments with our captured payments and the sales receipts:
 * - gateway captured, no captured payment of ours: `missing_in_ledger`;
 * - captured payment of ours the gateway does not list: `missing_in_gateway`;
 * - both, different amounts: `amount_mismatch`;
 * - a captured invoice collection sales never recorded (after a grace period): `missing_in_ledger`
 *   with `ledger = payment_records`.
 * Pure and order-independent; `reconcile(x, x)` reports nothing (property tests).
 */
export function reconcile(input: {
  readonly gateway: readonly GatewayPayment[];
  readonly ledger: readonly LedgerEntry[];
  readonly currency: string;
  readonly now: Date;
}): ReconciliationSummary {
  const gateway = input.gateway.filter(moneyMoved);
  const byGatewayId = new Map(gateway.map((g) => [g.gatewayPaymentId, g]));
  const ledgerIds = new Set(input.ledger.map((l) => l.gatewayPaymentId));
  const mismatches: MismatchDraft[] = [];
  for (const g of gateway) {
    if (ledgerIds.has(g.gatewayPaymentId)) continue;
    mismatches.push({
      kind: 'missing_in_ledger',
      organizationId: null,
      gatewayPaymentId: g.gatewayPaymentId,
      paymentId: null,
      gatewayAmount: g.amount,
      ledgerAmount: null,
      details: { ledger: 'payments', gatewayStatus: g.status },
    });
  }
  for (const entry of input.ledger) {
    const g = byGatewayId.get(entry.gatewayPaymentId);
    const base = {
      organizationId: entry.organizationId,
      gatewayPaymentId: entry.gatewayPaymentId,
      paymentId: entry.paymentId,
      ledgerAmount: entry.amount,
    };
    if (g === undefined) {
      mismatches.push({
        ...base,
        kind: 'missing_in_gateway',
        gatewayAmount: null,
        details: { ledger: 'payments' },
      });
      continue;
    }
    if (!g.amount.equals(entry.amount)) {
      mismatches.push({
        ...base,
        kind: 'amount_mismatch',
        gatewayAmount: g.amount,
        details: { ledger: 'payments' },
      });
    }
    const salesDue =
      entry.flow === 'business_collection' &&
      entry.referenceType === 'invoice' &&
      input.now.getTime() - entry.capturedAt.getTime() > SALES_RECORDING_GRACE_MS;
    if (salesDue && entry.recordedInSales === false) {
      mismatches.push({
        ...base,
        kind: 'missing_in_ledger',
        gatewayAmount: g.amount,
        details: { ledger: 'payment_records', referenceType: entry.referenceType },
      });
    }
  }
  return {
    gatewayCount: gateway.length,
    ledgerCount: input.ledger.length,
    gatewayTotal: Money.sum(
      gateway.map((g) => g.amount),
      input.currency,
    ),
    ledgerTotal: Money.sum(
      input.ledger.map((l) => l.amount),
      input.currency,
    ),
    mismatches,
  };
}

/** The reconciliation window for one calendar day in a timezone offset (IST is +05:30). */
export function dayWindow(runDate: string, offsetMinutes: number): { from: Date; to: Date } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(runDate)) throw new RangeError(`Invalid run date: ${runDate}`);
  const midnightUtc = Date.parse(`${runDate}T00:00:00.000Z`);
  const from = new Date(midnightUtc - offsetMinutes * 60_000);
  return { from, to: new Date(from.getTime() + 86_400_000) };
}

/** Yesterday's date (`YYYY-MM-DD`) in a timezone offset, for the daily job. */
export function previousDay(now: Date, offsetMinutes: number): string {
  const local = new Date(now.getTime() + offsetMinutes * 60_000 - 86_400_000);
  return local.toISOString().slice(0, 10);
}

export const IST_OFFSET_MINUTES = 330;

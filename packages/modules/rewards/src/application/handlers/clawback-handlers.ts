import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { systemMeta } from '../access';
import { type RewardsDeps } from '../deps';

type ClawbackDeps = Pick<RewardsDeps, 'purchases' | 'clawbacks' | 'riskSignals' | 'clock' | 'logger'>;

/** Score of a clawback flag: high enough for the platform's fraud triage list. */
export const CLAWBACK_FLAG_SCORE = 70;

/**
 * `RevokeUnredeemed`: the purchase leaves the customer's history, unredeemed vouchers from it are
 * revoked (`VoucherRevoked`), and consumed rewards follow each campaign's `onRefund` policy:
 * `revoke_points` emits `RewardRevoked`, `flag` raises a risk signal (idempotent per grant).
 */
async function clawback(
  deps: ClawbackDeps,
  organizationId: OrganizationId,
  invoiceId: string,
  reason: 'invoice_voided' | 'refund',
  correlationId: string,
): AsyncResult<void> {
  const marked = await deps.purchases.markVoid(organizationId, invoiceId);
  if (!marked.ok) return marked;
  const outcome = await deps.clawbacks.revokeForSource(organizationId, invoiceId, reason, systemMeta(deps.clock, correlationId));
  if (!outcome.ok) return outcome;
  for (const flag of outcome.value.flagged) {
    const recorded = await deps.riskSignals.record({
      organizationId,
      kind: 'redemption',
      subjectType: 'reward_grant',
      subjectId: flag.grantId,
      customerId: asId(flag.customerId),
      score: CLAWBACK_FLAG_SCORE,
      details: { campaignId: flag.campaignId, sourceInvoiceId: invoiceId, reason },
      source: 'rewards',
      dedupeKey: `clawback:${flag.grantId}`,
    });
    if (!recorded.ok) return recorded;
  }
  deps.logger.info('rewards.clawback', {
    organizationId,
    invoiceId,
    reason,
    revokedVouchers: outcome.value.revokedVouchers,
    revokedRewards: outcome.value.revokedRewards,
    flagged: outcome.value.flagged.length,
  });
  return ok();
}

export function clawbackVoidedInvoiceHandler(deps: ClawbackDeps): EventHandler<'InvoiceVoided'> {
  return defineHandler({
    name: 'rewards.clawbackVoidedInvoice',
    event: 'InvoiceVoided',
    handle: (event) =>
      clawback(deps, asId(event.payload.organizationId), event.payload.invoiceId, 'invoice_voided', event.correlationId),
  });
}

/** A full refund of an invoice payment claws back like a void; a partial refund keeps the rewards. */
export function clawbackRefundHandler(deps: ClawbackDeps): EventHandler<'PaymentRefunded'> {
  return defineHandler({
    name: 'rewards.clawbackRefund',
    event: 'PaymentRefunded',
    async handle(event, context) {
      const p = event.payload;
      if (p.flow !== 'business_collection' || p.referenceType !== 'invoice') return ok();
      if (p.isPartial) {
        context.logger.info('rewards.partial_refund_kept', { invoiceId: p.referenceId, refundId: p.refundId });
        return ok();
      }
      return clawback(deps, asId(p.organizationId), p.referenceId, 'refund', event.correlationId);
    },
  });
}

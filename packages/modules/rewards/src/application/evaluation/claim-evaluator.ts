import { err, ok, type AsyncResult } from '@pravah/kernel';
import { type ClaimProps } from '../../domain/claim';
import { RewardsErrors } from '../../domain/errors';
import { type WriteMeta } from '../../domain/ports';
import { type Facts } from '../../domain/rules/types';
import { zonedInstant } from '../../domain/time';
import { type RewardsDeps } from '../deps';
import { buildTraceRecord, type AwardSource } from './award-builder';
import { customerRuleFacts, externalPurchaseFacts, purchaseFactsOf, purchaseFromSnapshot } from './facts';
import { RewardEngine, type EngineDeps, type EngineOutcome } from './reward-engine';

export type ClaimEvaluatorDeps = EngineDeps &
  Pick<RewardsDeps, 'invoices' | 'purchases' | 'customers' | 'traces' | 'clock'>;

/**
 * Rewards for an approved or auto-matched claim, "as if invoice": a platform invoice (QR, number, or
 * an upload that turned out to match one) brings its real lines, total and branch; an external invoice
 * is known only by its amount and date (rules on items or branches do not match it). The award key is the purchase fingerprint, so a
 * purchase already rewarded through `InvoiceIssued` or another claim comes back as a duplicate. When
 * nothing is granted the traces are still stored, so the customer can see why.
 */
export class ClaimEvaluator {
  private readonly engine: RewardEngine;

  constructor(private readonly deps: ClaimEvaluatorDeps) {
    this.engine = new RewardEngine(deps);
  }

  async evaluate(claim: ClaimProps, meta: WriteMeta): AsyncResult<EngineOutcome> {
    const facts = await this.factsFor(claim);
    if (!facts.ok) return facts;
    const source: AwardSource = {
      type: 'claim',
      id: claim.id,
      invoiceId: claim.invoiceId,
      awardKey: claim.fingerprint,
    };
    const now = this.deps.clock.now();
    const outcome = await this.engine.run({
      organizationId: claim.organizationId,
      customerId: claim.customerId,
      facts: facts.value,
      source,
      campaignId: claim.campaignId,
      now,
      meta,
    });
    if (!outcome.ok) return outcome;
    if (outcome.value.granted.length === 0 && outcome.value.duplicates.length === 0) {
      for (const evaluation of outcome.value.evaluations) {
        const recorded = await this.deps.traces.record(
          buildTraceRecord(this.deps.ids, {
            organizationId: claim.organizationId,
            evaluation,
            facts: facts.value,
            source,
            stackingNote: null,
            now,
          }),
        );
        if (!recorded.ok) return recorded;
      }
    }
    return outcome;
  }

  private async factsFor(claim: ClaimProps): AsyncResult<Facts> {
    const currency = this.deps.config.currency;
    const profile = await this.deps.customers.forCustomer(claim.organizationId, claim.customerId);
    if (!profile.ok) return profile;
    if (claim.invoiceId !== null) {
      const snapshot = await this.deps.invoices.byId(claim.organizationId, claim.invoiceId);
      if (!snapshot.ok) return snapshot;
      if (snapshot.value === null) return err(RewardsErrors.ClaimInvoiceNotFound({ invoiceId: claim.invoiceId }));
      const record = purchaseFromSnapshot(snapshot.value);
      const prior = await this.deps.purchases.priorFacts(
        claim.organizationId,
        claim.customerId,
        { issuedAt: record.issuedAt, invoiceId: record.invoiceId },
        currency,
      );
      if (!prior.ok) return prior;
      return ok({
        source: { kind: 'claim', referralRole: null },
        purchase: purchaseFactsOf(record),
        customer: customerRuleFacts(claim.customerId, prior.value, profile.value, currency),
      });
    }
    if (claim.invoiceAmount === null || claim.invoiceDate === null) {
      return err(RewardsErrors.ClaimInvoiceDateInvalid({ claimId: claim.id }));
    }
    // Only the date is known: noon local time keeps a date-only purchase inside an all-day schedule.
    const occurredAt = zonedInstant(claim.invoiceDate, this.deps.config.defaultTimezone, '12:00');
    if (occurredAt === null) return err(RewardsErrors.ClaimInvoiceDateInvalid({ claimId: claim.id }));
    const prior = await this.deps.purchases.priorFacts(
      claim.organizationId,
      claim.customerId,
      { issuedAt: occurredAt, invoiceId: claim.id },
      currency,
    );
    if (!prior.ok) return prior;
    return ok({
      source: { kind: 'claim', referralRole: null },
      purchase: externalPurchaseFacts(claim.invoiceAmount, occurredAt),
      customer: customerRuleFacts(claim.customerId, prior.value, profile.value, currency),
    });
  }
}

/** Grant ids an outcome produced or found (for "rewards granted" in claim responses). */
export function grantIdsOf(outcome: EngineOutcome): readonly string[] {
  return [
    ...outcome.granted.flatMap((g) => g.items.map((i) => i.grantId)),
    ...outcome.duplicates.flatMap((d) => d.grantIds),
  ];
}

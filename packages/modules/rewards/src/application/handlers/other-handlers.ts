import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, err, ok, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { RewardsErrors } from '../../domain/errors';
import { type ReferralRole } from '../../domain/rules/types';
import { systemMeta } from '../access';
import { type RewardsDeps } from '../deps';
import { ClaimEvaluator, type ClaimEvaluatorDeps } from '../evaluation/claim-evaluator';
import { customerRuleFacts, purchaseFactsOf, zeroPurchase } from '../evaluation/facts';
import { RewardEngine, type EngineDeps } from '../evaluation/reward-engine';

/**
 * ADR-0075: `CustomerMerged` folds the losers' per-customer rows (campaign counters summed) and
 * repoints rewards' plain references (grants, coupons, coupon uses, holds, ledger, velocity) to the
 * survivor. `customers_merge` already repointed vouchers and claims; the fold is idempotent.
 */
export function foldMergedCustomersHandler(deps: Pick<RewardsDeps, 'merges' | 'clock'>): EventHandler<'CustomerMerged'> {
  return defineHandler({
    name: 'rewards.foldMergedCustomers',
    event: 'CustomerMerged',
    async handle(event) {
      const p = event.payload;
      const losers: CustomerId[] = p.mergedCustomerIds.filter((id) => id !== p.survivorCustomerId).map((id) => asId(id));
      if (losers.length === 0) return ok();
      const folded = await deps.merges.fold(
        asId(p.organizationId),
        asId(p.survivorCustomerId),
        losers,
        systemMeta(deps.clock, event.correlationId),
      );
      return folded.ok ? ok() : folded;
    },
  });
}

/** `ClaimApproved` (a reviewer's approval or an auto-match) → rewards "as if invoice". */
export function evaluateApprovedClaimHandler(
  deps: ClaimEvaluatorDeps & Pick<RewardsDeps, 'claims'>,
): EventHandler<'ClaimApproved'> {
  const evaluator = new ClaimEvaluator(deps);
  return defineHandler({
    name: 'rewards.evaluateApprovedClaim',
    event: 'ClaimApproved',
    async handle(event) {
      const p = event.payload;
      const claim = await deps.claims.findById(asId(p.organizationId), asId(p.claimId));
      if (!claim.ok) return claim;
      if (claim.value === null) return err(RewardsErrors.ClaimNotFound({ claimId: p.claimId }));
      const outcome = await evaluator.evaluate(claim.value, systemMeta(deps.clock, event.correlationId));
      return outcome.ok ? ok() : outcome;
    },
  });
}

/**
 * `ReferralCompleted` (engagement) → referral campaigns reward both people: the referrer and the
 * referred friend are evaluated separately (source `referral`, award keys per referral and role), with
 * the qualifying invoice's facts when the ledger has it.
 */
export function rewardReferralHandler(
  deps: EngineDeps & Pick<RewardsDeps, 'purchases' | 'customers' | 'clock'>,
): EventHandler<'ReferralCompleted'> {
  const engine = new RewardEngine(deps);
  return defineHandler({
    name: 'rewards.rewardReferral',
    event: 'ReferralCompleted',
    async handle(event) {
      const p = event.payload;
      const org: OrganizationId = asId(p.organizationId);
      const currency = deps.config.currency;
      const invoice = p.qualifyingInvoiceId === null ? null : await deps.purchases.find(org, p.qualifyingInvoiceId);
      if (invoice !== null && !invoice.ok) return invoice;
      const record = invoice?.value ?? null;
      const purchase = record === null ? zeroPurchase(currency, new Date(event.occurredAt)) : purchaseFactsOf(record);
      const roles: readonly (readonly [ReferralRole, string])[] = [
        ['referrer', p.referrerCustomerId],
        ['referred', p.referredCustomerId],
      ];
      for (const [role, rawCustomerId] of roles) {
        const customerId: CustomerId = asId(rawCustomerId);
        const profile = await deps.customers.forCustomer(org, customerId);
        if (!profile.ok) return profile;
        const prior = await deps.purchases.priorFacts(
          org,
          customerId,
          { issuedAt: purchase.occurredAt, invoiceId: p.qualifyingInvoiceId ?? p.referralId },
          currency,
        );
        if (!prior.ok) return prior;
        const outcome = await engine.run({
          organizationId: org,
          customerId,
          facts: {
            source: { kind: 'referral', referralRole: role },
            purchase,
            customer: customerRuleFacts(customerId, prior.value, profile.value, currency),
          },
          source: {
            type: 'referral',
            id: p.referralId,
            invoiceId: p.qualifyingInvoiceId,
            awardKey: `referral:${p.referralId}:${role}`,
          },
          campaignId: null,
          now: deps.clock.now(),
          meta: systemMeta(deps.clock, event.correlationId),
        });
        if (!outcome.ok) return outcome;
      }
      return ok();
    },
  });
}

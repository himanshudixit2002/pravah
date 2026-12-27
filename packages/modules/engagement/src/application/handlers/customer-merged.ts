import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok } from '@pravah/kernel';
import { workerContext } from '../access';
import { type EngagementDeps } from '../deps';
import { publishFrom } from '../events';

/**
 * `CustomerMerged` (ADR-0075): engagement owns per-customer aggregates the merge cannot repoint blindly.
 * Loyalty accounts fold into the survivor's (transfer entries on the immutable ledger, lots with their
 * expiry, lifetime points, tier); entries, results, winners, plays, free entries and referral codes move
 * to the survivor; a referral the merge turned into a self-referral is rejected. Idempotent.
 */
export function foldCustomersOnMergeHandler(
  deps: Pick<EngagementDeps, 'merges' | 'publisher' | 'ids' | 'clock' | 'logger'>,
): EventHandler<'CustomerMerged'> {
  return defineHandler({
    name: 'engagement.foldCustomersOnMerge',
    event: 'CustomerMerged',
    async handle(event) {
      const p = event.payload;
      const organizationId = asId<'OrganizationId'>(p.organizationId);
      const losers = p.mergedCustomerIds
        .filter((id) => id !== p.survivorCustomerId)
        .map((id) => asId<'CustomerId'>(id));
      if (losers.length === 0) return ok();
      const ctx = workerContext(deps, organizationId, event.correlationId);
      const report = await deps.merges.foldCustomers(
        organizationId,
        asId(p.survivorCustomerId),
        losers,
        ctx.clock.now(),
      );
      if (!report.ok) return report;
      await publishFrom(deps, ctx, [report.value.account]);
      deps.logger.info('customers folded', {
        organizationId,
        accounts: report.value.accountsFolded,
        rows: report.value.rowsRepointed,
      });
      return ok();
    },
  });
}

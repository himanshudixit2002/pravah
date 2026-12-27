import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok } from '@pravah/kernel';
import { workerContext } from '../access';
import { type EngagementDeps } from '../deps';
import { publishFrom } from '../events';

/**
 * `RewardRevoked` (rewards' clawback under a campaign's `revoke_points` policy): takes back the reward
 * points that grant credited. `RewardGranted` carries no grant id, so the credit is found by campaign,
 * customer, source invoice and amount; each revocation reverses one credit at most. The program's
 * `reverse_available` setting still keeps balances from going negative.
 */
export function reversePointsOnRewardRevokedHandler(
  deps: Pick<EngagementDeps, 'programs' | 'accounts' | 'publisher' | 'ids' | 'clock' | 'logger'>,
): EventHandler<'RewardRevoked'> {
  return defineHandler({
    name: 'engagement.reversePointsOnRewardRevoked',
    event: 'RewardRevoked',
    async handle(event) {
      const p = event.payload;
      if (p.rewardType !== 'points') return ok();
      const organizationId = asId<'OrganizationId'>(p.organizationId);
      const program = await deps.programs.find(organizationId);
      if (!program.ok) return program;
      if (program.value === null) return ok();
      const ctx = workerContext(deps, organizationId, event.correlationId);
      const written = await deps.accounts.reverseRewardCredit({
        organizationId,
        customerId: asId(p.customerId),
        campaignId: asId(p.campaignId),
        sourceInvoiceId: p.sourceInvoiceId === null ? null : asId(p.sourceInvoiceId),
        points: p.points,
        policy:
          program.value.voidPolicy === 'reverse_available' ? 'reverse_available' : 'reverse_full',
        now: ctx.clock.now(),
      });
      if (!written.ok) return written;
      await publishFrom(deps, ctx, [written.value.account]);
      return ok();
    },
  });
}

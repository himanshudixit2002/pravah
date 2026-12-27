import { defineHandler, type EventHandler, type EventOf } from '@pravah/events';
import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { clampWeight } from '../../domain/draw/entry';
import { parseMultiplierBp } from '../../domain/loyalty/earn';
import { InstantWinPlay } from '../../domain/instant-win/play';
import { workerContext } from '../access';
import { type EngagementDeps } from '../deps';
import { type EarnPointsUseCase } from '../earn-points';
import { publishFrom } from '../events';

type GrantDeps = Pick<
  EngagementDeps,
  'entries' | 'instantWin' | 'accounts' | 'referrals' | 'publisher' | 'ids' | 'clock' | 'logger'
>;

type Grant = EventOf<'RewardGranted'>;

/**
 * `RewardGranted` from a rewards campaign rule: draw entries join the campaign's draws, points and
 * invoice multipliers reach the loyalty ledger, an instant-win play lands in the wallet as pending, a
 * tier upgrade sets a floor. A grant for a referral marks it rewarded. The event id is the idempotency
 * key of every write, so a redelivery changes nothing.
 */
export function rewardGrantedHandler(
  deps: GrantDeps,
  earn: EarnPointsUseCase,
): EventHandler<'RewardGranted'> {
  return defineHandler({
    name: 'engagement.onRewardGranted',
    event: 'RewardGranted',
    async handle(event) {
      const p = event.payload;
      const ctx = workerContext(deps, asId(p.organizationId), event.correlationId);
      const applied = await applyGrant(deps, earn, event, ctx);
      if (!applied.ok) return applied;
      if (p.sourceType === 'referral' && p.sourceId !== null)
        return markReferralRewarded(deps, event);
      return ok();
    },
  });
}

async function applyGrant(
  deps: GrantDeps,
  earn: EarnPointsUseCase,
  event: Grant,
  ctx: ActorContext,
): AsyncResult<void> {
  const p = event.payload;
  const organizationId = asId<'OrganizationId'>(p.organizationId);
  const customerId = asId<'CustomerId'>(p.customerId);
  const invoiceId =
    p.sourceType === 'invoice' && p.sourceId !== null ? asId<'InvoiceId'>(p.sourceId) : null;
  const now = ctx.clock.now();
  switch (p.rewardType) {
    case 'draw_entries': {
      if (p.drawEntries === null || p.drawEntries < 1) return ok();
      const added = await deps.entries.addFromGrant({
        id: deps.ids.next<'DrawEntryId'>(),
        organizationId,
        campaignId: asId(p.campaignId),
        requestedDrawId: p.drawId === null ? null : asId(p.drawId),
        customerId,
        weight: clampWeight(p.drawEntries),
        sourceRef: event.id,
        sourceInvoiceId: invoiceId,
        now,
      });
      return added.ok ? ok() : added;
    }
    case 'points': {
      if (p.points === null) return ok();
      const r = await earn.forReward(
        {
          organizationId,
          customerId,
          campaignId: asId(p.campaignId),
          grantRef: event.id,
          points: p.points,
          sourceInvoiceId: invoiceId,
          at: new Date(event.occurredAt),
        },
        ctx,
      );
      return r.ok ? ok() : r;
    }
    case 'points_multiplier': {
      const multiplierBp = parseMultiplierBp(p.pointsMultiplierBasisPoints);
      if (multiplierBp === null || invoiceId === null) {
        deps.logger.warn('multiplier grant ignored', {
          eventId: event.id,
          reason: 'needs an invoice and a multiplier above 1x',
        });
        return ok();
      }
      const r = await earn.applyMultiplier(
        {
          organizationId,
          customerId,
          campaignId: asId(p.campaignId),
          invoiceId,
          multiplierBp,
          grantRef: event.id,
        },
        ctx,
      );
      return r.ok ? ok() : r;
    }
    case 'instant_win_play': {
      const play = InstantWinPlay.grant({
        id:
          p.instantWinPlayId === null
            ? deps.ids.next<'InstantWinPlayId'>()
            : asId(p.instantWinPlayId),
        organizationId,
        campaignId: asId(p.campaignId),
        customerId,
        grantRef: event.id,
        now,
      });
      const r = await deps.instantWin.grantPlay(play);
      return r.ok ? ok() : r;
    }
    case 'tier_upgrade': {
      if (p.tierKey === null) return ok();
      const r = await deps.accounts.upgradeTier(organizationId, customerId, p.tierKey, now);
      if (!r.ok) {
        // A campaign naming a tier the program does not have is a configuration problem, not a retry.
        if (r.error.code === 'TIER_UNKNOWN' || r.error.code === 'LOYALTY_NOT_CONFIGURED') {
          deps.logger.warn('tier upgrade ignored', { eventId: event.id, code: r.error.code });
          return ok();
        }
        return r;
      }
      await publishFrom(deps, ctx, [r.value.account]);
      return ok();
    }
    case 'coupon':
    case 'voucher':
    case 'discount':
    case 'free_item':
    case 'free_delivery':
      return ok();
  }
}

async function markReferralRewarded(deps: GrantDeps, event: Grant): AsyncResult<void> {
  const p = event.payload;
  if (p.sourceId === null) return ok();
  const referral = await deps.referrals.findById(asId(p.organizationId), asId(p.sourceId));
  if (!referral.ok) return referral;
  if (referral.value?.status !== 'qualified') return ok();
  const marked = referral.value.markRewarded(deps.clock.now());
  if (!marked.ok) return marked;
  const saved = await deps.referrals.markRewarded(referral.value);
  return saved.ok ? ok() : saved;
}

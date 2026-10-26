import { defineHandler, type EventHandler } from '@pravah/events';
import { asId } from '@pravah/kernel';
import { dayOf } from '../../domain/calendar';
import { NO_BRANCH_KEY, campaignChange, type CampaignChange } from '../../domain/campaigns';
import { platformDelta } from '../../domain/platform';
import { handlerName, organizationOf, settle, settleAll, type HandlerDeps } from './support';

function base(
  organizationId: string,
  campaignId: string,
  at: string,
): Pick<CampaignChange, 'organizationId' | 'campaignId' | 'at'> {
  return { organizationId: organizationOf(organizationId), campaignId, at: new Date(at) };
}

export function onCampaignActivated(deps: HandlerDeps): EventHandler<'CampaignActivated'> {
  return defineHandler({
    name: handlerName('CampaignActivated'),
    event: 'CampaignActivated',
    async handle(event, context) {
      const p = event.payload;
      const change = campaignChange(base(p.organizationId, p.campaignId, event.occurredAt), {
        status: {
          status: 'active',
          details: {
            name: p.name,
            templateKey: p.templateKey,
            startsAt: new Date(p.startsAt),
            endsAt: p.endsAt === null ? null : new Date(p.endsAt),
          },
        },
      });
      return settleAll(
        [
          () => deps.growth.applyCampaign(event.id, change),
          () =>
            deps.platform.applyPlatform(
              event.id,
              platformDelta(dayOf(deps.calendar, event.occurredAt), { campaignsActivated: 1 }),
            ),
        ],
        context,
        event,
      );
    },
  });
}

export function onCampaignPaused(deps: HandlerDeps): EventHandler<'CampaignPaused'> {
  return defineHandler({
    name: handlerName('CampaignPaused'),
    event: 'CampaignPaused',
    async handle(event, context) {
      const p = event.payload;
      const change = campaignChange(base(p.organizationId, p.campaignId, event.occurredAt), {
        status: { status: 'paused', details: null },
      });
      return settle(await deps.growth.applyCampaign(event.id, change), context, event);
    },
  });
}

export function onCampaignEnded(deps: HandlerDeps): EventHandler<'CampaignEnded'> {
  return defineHandler({
    name: handlerName('CampaignEnded'),
    event: 'CampaignEnded',
    async handle(event, context) {
      const p = event.payload;
      const change = campaignChange(base(p.organizationId, p.campaignId, p.endedAt), {
        status: { status: 'ended', details: null },
      });
      return settle(await deps.growth.applyCampaign(event.id, change), context, event);
    },
  });
}

/** Every reward counts in the funnel; draw entries also feed the draw's live entry count. */
export function onRewardGranted(deps: HandlerDeps): EventHandler<'RewardGranted'> {
  return defineHandler({
    name: handlerName('RewardGranted'),
    event: 'RewardGranted',
    async handle(event, context) {
      const p = event.payload;
      const customerId = asId<'CustomerId'>(p.customerId);
      const steps = [
        () =>
          deps.growth.applyCampaign(
            event.id,
            campaignChange(base(p.organizationId, p.campaignId, event.occurredAt), {
              increments: { rewardsGranted: 1 },
              participant: customerId,
            }),
          ),
      ];
      const entries = p.drawEntries ?? 0;
      if (p.drawId !== null && entries > 0) {
        const drawId = p.drawId;
        steps.push(() =>
          deps.growth.applyDraw(event.id, {
            kind: 'entries',
            organizationId: organizationOf(p.organizationId),
            drawId,
            campaignId: p.campaignId,
            customerId,
            entries,
          }),
        );
      }
      return settleAll(steps, context, event);
    },
  });
}

export function onVoucherIssued(deps: HandlerDeps): EventHandler<'VoucherIssued'> {
  return defineHandler({
    name: handlerName('VoucherIssued'),
    event: 'VoucherIssued',
    async handle(event, context) {
      const p = event.payload;
      return settleAll(
        [
          () =>
            deps.growth.applyCampaign(
              event.id,
              campaignChange(base(p.organizationId, p.campaignId, event.occurredAt), {
                increments: { issued: 1 },
                participant: asId<'CustomerId'>(p.customerId),
              }),
            ),
          () =>
            deps.platform.applyPlatform(
              event.id,
              platformDelta(dayOf(deps.calendar, event.occurredAt), { vouchersIssued: 1 }),
            ),
        ],
        context,
        event,
      );
    },
  });
}

/** Redemption cost per branch, and the invoice whose value is attributed to the campaign. */
export function onVoucherRedeemed(deps: HandlerDeps): EventHandler<'VoucherRedeemed'> {
  return defineHandler({
    name: handlerName('VoucherRedeemed'),
    event: 'VoucherRedeemed',
    async handle(event, context) {
      const p = event.payload;
      const cost = BigInt(p.value.amount);
      return settleAll(
        [
          () =>
            deps.growth.applyCampaign(
              event.id,
              campaignChange(base(p.organizationId, p.campaignId, p.redeemedAt), {
                increments: { redeemed: 1 },
                rewardCost: cost,
                currency: p.value.currency,
                branch: {
                  key: p.branchId ?? NO_BRANCH_KEY,
                  performance: { redeemed: 1, rewardCost: cost },
                },
                participant: asId<'CustomerId'>(p.customerId),
                invoiceId: p.invoiceId,
              }),
            ),
          () =>
            deps.platform.applyPlatform(
              event.id,
              platformDelta(dayOf(deps.calendar, p.redeemedAt), { vouchersRedeemed: 1 }),
            ),
        ],
        context,
        event,
      );
    },
  });
}

export function onVoucherExpired(deps: HandlerDeps): EventHandler<'VoucherExpired'> {
  return defineHandler({
    name: handlerName('VoucherExpired'),
    event: 'VoucherExpired',
    async handle(event, context) {
      const p = event.payload;
      const change = campaignChange(base(p.organizationId, p.campaignId, p.expiredAt), {
        increments: { expired: 1 },
      });
      return settle(await deps.growth.applyCampaign(event.id, change), context, event);
    },
  });
}

export function onVoucherRevoked(deps: HandlerDeps): EventHandler<'VoucherRevoked'> {
  return defineHandler({
    name: handlerName('VoucherRevoked'),
    event: 'VoucherRevoked',
    async handle(event, context) {
      const p = event.payload;
      const change = campaignChange(base(p.organizationId, p.campaignId, event.occurredAt), {
        increments: { revoked: 1 },
      });
      return settle(await deps.growth.applyCampaign(event.id, change), context, event);
    },
  });
}

export function onCouponRedeemed(deps: HandlerDeps): EventHandler<'CouponRedeemed'> {
  return defineHandler({
    name: handlerName('CouponRedeemed'),
    event: 'CouponRedeemed',
    async handle(event, context) {
      const p = event.payload;
      const change = campaignChange(base(p.organizationId, p.campaignId, p.redeemedAt), {
        increments: { couponRedemptions: 1 },
        rewardCost: BigInt(p.discount.amount),
        currency: p.discount.currency,
        participant: p.customerId === null ? null : asId<'CustomerId'>(p.customerId),
        invoiceId: p.invoiceId,
      });
      return settle(await deps.growth.applyCampaign(event.id, change), context, event);
    },
  });
}

import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ScheduleTickOutput } from '../../contracts/campaigns';
import { metaOf, requireService } from '../access';
import { type RewardsDeps } from '../deps';
import { ensureCampaignSlot } from './support';

/**
 * The campaign job (pg_cron, service role): starts scheduled campaigns at their start, ends campaigns
 * whose window closed, and ends active campaigns whose budget or issuance cap is used up. A start that
 * would exceed the plan's `active_campaigns` limit is skipped and retried on the next tick. One failing
 * campaign never stops the sweep.
 */
export class ScheduleTickUseCase {
  constructor(private readonly deps: Pick<RewardsDeps, 'campaigns' | 'entitlements' | 'config'>) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<ScheduleTickOutput> {
    const service = requireService(ctx);
    if (!service.ok) return service;
    const now = ctx.clock.now();
    const due = await this.deps.campaigns.listDue(now, this.deps.config.scheduleTickBatch);
    if (!due.ok) return due;
    let activated = 0;
    let ended = 0;
    let skipped = 0;
    for (const campaign of due.value) {
      const next = campaign.dueTransition(now);
      if (next === null) continue;
      const slot = await ensureCampaignSlot(this.deps, campaign, next.event);
      if (!slot.ok) {
        skipped += 1;
        ctx.logger.warn('rewards.tick_slot_unavailable', { campaignId: campaign.id, code: slot.error.code });
        continue;
      }
      const version = campaign.snapshot().version;
      const transition = campaign.transition(next.event, now, null, next.reason ?? 'manual');
      const saved = transition.ok
        ? await this.deps.campaigns.transition(campaign, transition.value, version, metaOf(ctx))
        : transition;
      if (!saved.ok) {
        skipped += 1;
        ctx.logger.warn('rewards.tick_failed', { campaignId: campaign.id, code: saved.error.code });
        continue;
      }
      if (next.event === 'end') ended += 1;
      else activated += 1;
    }
    return ok({ activated, ended, skipped });
  }
}

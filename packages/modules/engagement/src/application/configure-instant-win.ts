import {
  asId,
  ensureFeature,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type Money,
} from '@pravah/kernel';
import {
  ConfigureInstantWinInputSchema,
  type ConfigureInstantWinInput,
  type InstantWinConfigDto,
} from '../contracts/instant-win';
import { EngagementErrors } from '../domain/errors';
import { configureInstantWin, type InstantWinSegment } from '../domain/instant-win/config';
import { checkVersion, memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toInstantWinConfigDto } from './dto';
import { moneyOf, parseInput } from './validate';

/**
 * Sets up a campaign's scratch card or spin wheel (`gift.manage`, feature `instant_win`): segments with
 * odds that add up to 100%, the budget everything won counts against, and an optional plays cap.
 */
export class ConfigureInstantWinUseCase {
  constructor(
    private readonly deps: Pick<EngagementDeps, 'instantWin' | 'prizes' | 'entitlements'>,
  ) {}

  async execute(
    input: ConfigureInstantWinInput,
    ctx: ActorContext,
  ): AsyncResult<InstantWinConfigDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.giftManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ConfigureInstantWinInputSchema, input);
    if (!parsed.ok) return parsed;
    const feature = await ensureFeature(this.deps.entitlements, orgId.value, 'instant_win');
    if (!feature.ok) return feature;
    const p = parsed.value;
    const budget = moneyOf(p.budget, 'budget');
    if (!budget.ok) return budget;
    const segments: InstantWinSegment[] = [];
    for (const [index, s] of p.segments.entries()) {
      let voucherValue: Money | null = null;
      if (s.voucherValue !== null) {
        const value = moneyOf(s.voucherValue, `segments.${index}.voucherValue`);
        if (!value.ok) return value;
        voucherValue = value.value;
      }
      segments.push({
        label: s.label,
        prizeId: s.prizeId ? asId(s.prizeId) : null,
        voucherValue,
        oddsBp: s.oddsBp,
      });
    }
    const prizeIds = [...new Set(segments.flatMap((s) => (s.prizeId ? [s.prizeId] : [])))];
    const prizes = await this.deps.prizes.findByIds(orgId.value, prizeIds);
    if (!prizes.ok) return prizes;
    for (const prizeId of prizeIds) {
      const prize = prizes.value.find((x) => x.id === prizeId);
      if (!prize) return err(EngagementErrors.PrizeNotFound({ prizeId }));
      if (!prize.isAvailable()) return err(EngagementErrors.PrizeInactive({ prizeId }));
    }
    const campaignId = asId<'CampaignId'>(p.campaignId);
    const previous = await this.deps.instantWin.findConfig(orgId.value, campaignId);
    if (!previous.ok) return previous;
    const version = checkVersion(
      previous.value?.version ?? 0,
      p.expectedVersion,
      'instant_win_config',
    );
    if (!version.ok) return version;
    const config = configureInstantWin(
      {
        campaignId,
        organizationId: orgId.value,
        game: p.game,
        segments,
        budget: budget.value,
        playsCap: p.playsCap,
        isActive: p.isActive,
      },
      previous.value,
    );
    if (!config.ok) return config;
    const saved = await this.deps.instantWin.saveConfig(config.value, previous.value?.version ?? 0);
    if (!saved.ok) return saved;
    return ok(toInstantWinConfigDto(saved.value));
  }
}

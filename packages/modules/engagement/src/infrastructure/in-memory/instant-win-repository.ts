import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type Money,
  type OrganizationId,
} from '@pravah/kernel';
import { EngagementErrors } from '../../domain/errors';
import { type CampaignId, type InstantWinPlayId, type PrizeId } from '../../domain/ids';
import { budgetRemaining, type InstantWinConfigProps } from '../../domain/instant-win/config';
import { decideOutcome } from '../../domain/instant-win/decide-outcome';
import { InstantWinPlay } from '../../domain/instant-win/play';
import { type InstantWinRepository, type PlayDecision, type PlayState } from '../../domain/ports';
import { Prize } from '../../domain/prize';
import { InMemoryEngagementStore } from './store';

const configKey = (organizationId: string, campaignId: string) =>
  InMemoryEngagementStore.key(organizationId, campaignId);

/** In-memory mirror of `engagement_play_instant_win`: the outcome is re-derived and enforced here. */
export class InMemoryInstantWinRepository implements InstantWinRepository {
  constructor(private readonly store: InMemoryEngagementStore) {}

  findConfig(
    organizationId: OrganizationId,
    campaignId: CampaignId,
  ): AsyncResult<InstantWinConfigProps | null> {
    return Promise.resolve(
      ok(this.store.instantWinConfigs.get(configKey(organizationId, campaignId)) ?? null),
    );
  }

  playState(organizationId: OrganizationId, campaignId: CampaignId): AsyncResult<PlayState | null> {
    const config = this.store.instantWinConfigs.get(configKey(organizationId, campaignId));
    if (!config) return Promise.resolve(ok(null));
    const prizes = config.segments
      .flatMap((s) => (s.prizeId ? [this.store.prizes.get(s.prizeId)] : []))
      .flatMap((p) => (p?.organizationId === organizationId ? [Prize.rehydrate(p)] : []));
    return Promise.resolve(ok({ config, prizes }));
  }

  saveConfig(
    config: InstantWinConfigProps,
    expectedVersion: number,
  ): AsyncResult<InstantWinConfigProps> {
    const key = configKey(config.organizationId, config.campaignId);
    const stored = this.store.instantWinConfigs.get(key);
    if ((stored?.version ?? 0) !== expectedVersion) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'instant_win_config',
            actual: stored?.version ?? 0,
            expected: expectedVersion,
          }),
        ),
      );
    }
    // Spend and plays move only through plays; a reconfiguration keeps the stored counters.
    const next = {
      ...config,
      spent: stored?.spent ?? config.spent,
      playsUsed: stored?.playsUsed ?? config.playsUsed,
    };
    this.store.instantWinConfigs.set(key, next);
    return Promise.resolve(ok(next));
  }

  grantPlay(play: InstantWinPlay): AsyncResult<InstantWinPlay> {
    const p = play.snapshot();
    const existing = [...this.store.plays.values()].find((x) => x.grantRef === p.grantRef);
    if (existing) return Promise.resolve(ok(InstantWinPlay.rehydrate(existing)));
    const row = { ...p, customerId: this.store.resolveCustomer(p.organizationId, p.customerId) };
    this.store.plays.set(row.id, row);
    return Promise.resolve(ok(InstantWinPlay.rehydrate(row)));
  }

  findPlay(id: InstantWinPlayId): AsyncResult<InstantWinPlay | null> {
    const row = this.store.plays.get(id);
    return Promise.resolve(ok(row ? InstantWinPlay.rehydrate(row) : null));
  }

  recordPlay(play: InstantWinPlay, decision: PlayDecision): AsyncResult<InstantWinPlay> {
    const stored = this.store.plays.get(play.id);
    if (!stored)
      return Promise.resolve(err(EngagementErrors.InstantWinPlayNotFound({ playId: play.id })));
    if (stored.status !== 'pending')
      return Promise.resolve(err(EngagementErrors.InstantWinAlreadyPlayed({ playId: play.id })));
    const key = configKey(stored.organizationId, stored.campaignId);
    const config = this.store.instantWinConfigs.get(key);
    if (!config) return Promise.resolve(err(EngagementErrors.InstantWinNotConfigured()));
    if (config.version !== decision.configVersion) {
      return Promise.resolve(err(CommonErrors.Conflict({ record: 'instant_win_config' })));
    }
    if (!config.isActive) return Promise.resolve(err(EngagementErrors.InstantWinInactive()));
    if (config.playsCap !== null && config.playsUsed >= config.playsCap) {
      return Promise.resolve(
        err(EngagementErrors.InstantWinPlaysCapReached({ playsCap: config.playsCap })),
      );
    }
    const prizeValues = new Map<PrizeId, Money>();
    const prizeStock = new Map<PrizeId, number>();
    for (const s of config.segments) {
      const prize = s.prizeId ? this.store.prizes.get(s.prizeId) : undefined;
      if (s.prizeId && prize) {
        prizeValues.set(s.prizeId, prize.value);
        prizeStock.set(s.prizeId, prize.isActive && prize.deletedAt === null ? prize.stock : 0);
      }
    }
    const fresh = decideOutcome(
      config.segments,
      { budgetRemaining: budgetRemaining(config), prizeValues, prizeStock },
      decision.rolls,
    );
    if (
      fresh.segmentIndex !== decision.outcome.segmentIndex ||
      fresh.outcome !== decision.outcome.outcome
    ) {
      return Promise.resolve(err(EngagementErrors.InstantWinExhausted({ playId: play.id })));
    }
    this.store.instantWinConfigs.set(key, {
      ...config,
      spent: fresh.cost ? config.spent.add(fresh.cost) : config.spent,
      playsUsed: config.playsUsed + 1,
    });
    if (fresh.prizeId) {
      const prize = this.store.prizes.get(fresh.prizeId);
      if (prize) this.store.prizes.set(prize.id, { ...prize, stock: prize.stock - 1 });
    }
    if (decision.winner) this.store.winners.set(decision.winner.id, decision.winner.snapshot());
    this.store.plays.set(play.id, play.snapshot());
    return Promise.resolve(ok(InstantWinPlay.rehydrate(play.snapshot())));
  }
}

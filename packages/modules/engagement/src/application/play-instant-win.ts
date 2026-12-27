import {
  CommonErrors,
  asId,
  err,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type Money,
} from '@pravah/kernel';
import { PlayIdInputSchema, type PlayIdInput, type PlayRevealDto } from '../contracts/instant-win';
import { EngagementErrors } from '../domain/errors';
import { type PrizeId } from '../domain/ids';
import { budgetRemaining } from '../domain/instant-win/config';
import {
  decideOutcome,
  rollOutcome,
  type OutcomeRolls,
} from '../domain/instant-win/decide-outcome';
import { InstantWinPlay } from '../domain/instant-win/play';
import { Winner } from '../domain/winner';
import { ownCustomer } from './access';
import { type EngagementDeps } from './deps';
import { toPlayRevealDto } from './dto';
import { publishFrom } from './events';
import { parseInput, withRetries } from './validate';

type PlayDeps = Pick<
  EngagementDeps,
  'instantWin' | 'customers' | 'random' | 'publisher' | 'ids' | 'config'
>;

/**
 * Plays a granted scratch card or spin (SPEC: Instant-win games). The outcome is decided here, on the
 * server, from the `RandomnessSource` port within the configured odds and the remaining budget, plays cap
 * and prize stock; the client only animates the returned reveal. The SQL write re-derives the outcome
 * from the rolls under row locks and refuses it if a concurrent play exhausted the budget or stock, in
 * which case the same rolls are decided again against the fresh state (odds stay honest).
 */
export class PlayInstantWinUseCase {
  constructor(private readonly deps: PlayDeps) {}

  async execute(input: PlayIdInput, ctx: ActorContext): AsyncResult<PlayRevealDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(PlayIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.instantWin.findPlay(asId(parsed.value.playId));
    if (!found.ok) return found;
    const play = found.value;
    if (play === null)
      return err(EngagementErrors.InstantWinPlayNotFound({ playId: parsed.value.playId }));
    const customer = await ownCustomer(this.deps, ctx, play.organizationId);
    if (!customer.ok || customer.value !== play.customerId) {
      return err(EngagementErrors.InstantWinPlayNotFound({ playId: play.id }));
    }
    if (play.status !== 'pending')
      return err(EngagementErrors.InstantWinAlreadyPlayed({ playId: play.id }));
    const rolls = rollOutcome(this.deps.random);
    return withRetries(
      this.deps.config.writeRetries,
      (e: DomainError) => e.code === 'INSTANT_WIN_EXHAUSTED' || e.code === 'CONFLICT',
      () => this.attempt(play, rolls, ctx),
    );
  }

  private async attempt(
    played: InstantWinPlay,
    rolls: OutcomeRolls,
    ctx: ActorContext,
  ): AsyncResult<PlayRevealDto> {
    const play = InstantWinPlay.rehydrate(played.snapshot());
    const state = await this.deps.instantWin.playState(play.organizationId, play.campaignId);
    if (!state.ok) return state;
    if (state.value === null)
      return err(EngagementErrors.InstantWinNotConfigured({ campaignId: play.campaignId }));
    const { config, prizes } = state.value;
    if (!config.isActive) return err(EngagementErrors.InstantWinInactive());
    if (config.playsCap !== null && config.playsUsed >= config.playsCap) {
      return err(EngagementErrors.InstantWinPlaysCapReached({ playsCap: config.playsCap }));
    }
    const prizeValues = new Map<PrizeId, Money>(prizes.map((p) => [p.id, p.value]));
    const prizeStock = new Map<PrizeId, number>(
      prizes.map((p) => [p.id, p.isAvailable() ? p.stock : 0]),
    );
    const outcome = decideOutcome(
      config.segments,
      { budgetRemaining: budgetRemaining(config), prizeValues, prizeStock },
      rolls,
    );
    const now = ctx.clock.now();
    let winner: Winner | null = null;
    if (outcome.prizeId !== null) {
      const prize = prizes.find((p) => p.id === outcome.prizeId);
      if (!prize)
        return err(CommonErrors.Unexpected({ reason: 'prize vanished', prizeId: outcome.prizeId }));
      winner = Winner.announce({
        id: this.deps.ids.next<'WinnerId'>(),
        organizationId: play.organizationId,
        drawId: null,
        playId: play.id,
        customerId: play.customerId,
        prize,
        tierNo: null,
        announcedAt: now,
      });
    }
    const recorded = play.play(
      config.game,
      config.segments,
      outcome,
      rolls,
      winner?.id ?? null,
      now,
    );
    if (!recorded.ok) return recorded;
    const saved = await this.deps.instantWin.recordPlay(play, {
      configVersion: config.version,
      rolls,
      outcome,
      winner,
    });
    if (!saved.ok) return saved;
    await publishFrom(this.deps, ctx, [play, winner]);
    const reveal = saved.value.reveal();
    if (reveal === null) return err(CommonErrors.Unexpected({ reason: 'play not recorded' }));
    const prizeName =
      reveal.prizeId === null ? null : (prizes.find((p) => p.id === reveal.prizeId)?.name ?? null);
    return ok(toPlayRevealDto(reveal, prizeName));
  }
}

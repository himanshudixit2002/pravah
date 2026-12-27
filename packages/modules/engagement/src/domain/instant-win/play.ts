import {
  err,
  ok,
  type CustomerId,
  type DomainError,
  type Money,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { EngagementErrors } from '../errors';
import { type CampaignId, type InstantWinPlayId, type PrizeId, type WinnerId } from '../ids';
import { EventCollector, isoString, pendingEvent, type PendingEvent } from '../pending-event';
import { defineStateMachine } from '../state-machine';
import { isWinning, type Game, type InstantWinSegment } from './config';
import { type InstantWinOutcome, type OutcomeRolls } from './decide-outcome';

export const PLAY_STATUSES = ['pending', 'played'] as const;
export type PlayStatus = (typeof PLAY_STATUSES)[number];

export const playStatusMachine = defineStateMachine<PlayStatus, 'play'>({
  pending: { play: 'played' },
  played: {},
});

/** The wheel or card as it looked when played, so a replayed animation always matches. */
export interface SegmentView {
  readonly label: string;
  readonly isWinning: boolean;
}

/**
 * A granted play waiting in the customer's wallet (`pending`), then its pre-decided outcome
 * (`played`). `grantRef` is the `RewardGranted` event id, so a redelivered grant never adds a play.
 */
export interface InstantWinPlayProps {
  readonly id: InstantWinPlayId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly customerId: CustomerId;
  readonly grantRef: string;
  readonly status: PlayStatus;
  readonly game: Game | null;
  readonly segments: readonly SegmentView[];
  readonly outcome: 'win' | 'lose' | null;
  readonly segmentIndex: number | null;
  readonly roll: number | null;
  readonly fallbackRoll: number | null;
  readonly prizeId: PrizeId | null;
  readonly voucherValue: Money | null;
  readonly winnerId: WinnerId | null;
  readonly playedAt: Date | null;
  readonly createdAt: Date;
}

/** What the client animates: the segments in order and the index it must stop on. */
export interface PlayReveal {
  readonly playId: InstantWinPlayId;
  readonly game: Game;
  readonly segments: readonly SegmentView[];
  readonly winningSegmentIndex: number;
  readonly outcome: 'win' | 'lose';
  readonly prizeId: PrizeId | null;
  readonly voucherValue: Money | null;
  readonly winnerId: WinnerId | null;
}

export class InstantWinPlay {
  private readonly events = new EventCollector();

  private constructor(private props: InstantWinPlayProps) {}

  static grant(input: {
    readonly id: InstantWinPlayId;
    readonly organizationId: OrganizationId;
    readonly campaignId: CampaignId;
    readonly customerId: CustomerId;
    readonly grantRef: string;
    readonly now: Date;
  }): InstantWinPlay {
    return new InstantWinPlay({
      id: input.id,
      organizationId: input.organizationId,
      campaignId: input.campaignId,
      customerId: input.customerId,
      grantRef: input.grantRef,
      status: 'pending',
      game: null,
      segments: [],
      outcome: null,
      segmentIndex: null,
      roll: null,
      fallbackRoll: null,
      prizeId: null,
      voucherValue: null,
      winnerId: null,
      playedAt: null,
      createdAt: input.now,
    });
  }

  static rehydrate(props: InstantWinPlayProps): InstantWinPlay {
    return new InstantWinPlay(props);
  }

  get id(): InstantWinPlayId {
    return this.props.id;
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }

  get customerId(): CustomerId {
    return this.props.customerId;
  }

  get campaignId(): CampaignId {
    return this.props.campaignId;
  }

  get status(): PlayStatus {
    return this.props.status;
  }

  /** Records the outcome decided at play time; emits `InstantWinPlayed` (and a voucher win event). */
  play(
    game: Game,
    segments: readonly InstantWinSegment[],
    outcome: InstantWinOutcome,
    rolls: OutcomeRolls,
    winnerId: WinnerId | null,
    now: Date,
  ): Result<void, DomainError> {
    if (this.props.status !== 'pending') {
      return err(EngagementErrors.InstantWinAlreadyPlayed({ playId: this.id }));
    }
    const next = playStatusMachine.transition(this.props.status, 'play');
    if (!next.ok) return next;
    this.props = {
      ...this.props,
      status: next.value,
      game,
      segments: segments.map((s) => ({ label: s.label, isWinning: isWinning(s) })),
      outcome: outcome.outcome,
      segmentIndex: outcome.segmentIndex,
      roll: rolls.roll,
      fallbackRoll: rolls.fallbackRoll,
      prizeId: outcome.prizeId,
      voucherValue: outcome.voucherValue,
      winnerId,
      playedAt: now,
    };
    this.events.record(
      pendingEvent('InstantWinPlayed', {
        organizationId: this.props.organizationId,
        playId: this.id,
        campaignId: this.props.campaignId,
        customerId: this.props.customerId,
        game,
        outcome: outcome.outcome,
        prizeId: outcome.prizeId,
        voucherId: null,
        playedAt: isoString(now),
      }),
    );
    if (outcome.voucherValue !== null) {
      this.events.record(
        pendingEvent('InstantWinVoucherWon', {
          organizationId: this.props.organizationId,
          playId: this.id,
          campaignId: this.props.campaignId,
          customerId: this.props.customerId,
          value: outcome.voucherValue.toJSON(),
          wonAt: isoString(now),
        }),
      );
    }
    return ok();
  }

  /** Reveal data for a played play (never for a pending one: nothing is decided before play). */
  reveal(): PlayReveal | null {
    const p = this.props;
    if (p.status !== 'played' || p.game === null || p.outcome === null || p.segmentIndex === null) {
      return null;
    }
    return {
      playId: p.id,
      game: p.game,
      segments: p.segments.map((s) => ({ ...s })),
      winningSegmentIndex: p.segmentIndex,
      outcome: p.outcome,
      prizeId: p.prizeId,
      voucherValue: p.voucherValue,
      winnerId: p.winnerId,
    };
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  snapshot(): InstantWinPlayProps {
    return { ...this.props, segments: [...this.props.segments] };
  }
}

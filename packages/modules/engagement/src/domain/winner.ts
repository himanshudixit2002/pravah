import {
  err,
  ok,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { EngagementErrors } from './errors';
import { type DrawId, type FileId, type InstantWinPlayId, type WinnerId } from './ids';
import { EventCollector, isoString, pendingEvent, type PendingEvent } from './pending-event';
import { type Prize } from './prize';
import { defineStateMachine } from './state-machine';
import { optionalText, requiredText } from './validation';

/** notified → verified → claimed → fulfilling → delivered, or forfeited (deadline or disqualified). */
export const WINNER_STATUSES = [
  'notified',
  'verified',
  'claimed',
  'fulfilling',
  'delivered',
  'forfeited',
] as const;
export type WinnerStatus = (typeof WINNER_STATUSES)[number];

export type WinnerEvent = 'verify' | 'claim' | 'start_fulfilment' | 'deliver' | 'forfeit';

export const winnerStatusMachine = defineStateMachine<WinnerStatus, WinnerEvent>({
  notified: { verify: 'verified', forfeit: 'forfeited' },
  verified: { claim: 'claimed', forfeit: 'forfeited' },
  claimed: { start_fulfilment: 'fulfilling', forfeit: 'forfeited' },
  fulfilling: { deliver: 'delivered' },
  delivered: {},
  forfeited: {},
});

/** States in which the claim deadline still applies (the winner has not claimed yet). */
export const AWAITING_CLAIM: readonly WinnerStatus[] = ['notified', 'verified'];

export interface DeliveryAddress {
  readonly line1: string;
  readonly line2: string | null;
  readonly city: string;
  readonly stateCode: string | null;
  readonly pincode: string;
  readonly phone: string | null;
}

export type PrizeClaimDetails =
  | { readonly method: 'delivery'; readonly address: DeliveryAddress }
  | { readonly method: 'pickup'; readonly pickupAt: string; readonly branchId: string | null };

export interface FulfilmentDetails {
  readonly carrier: string | null;
  readonly trackingRef: string | null;
  readonly note: string | null;
}

export type ForfeitReason = 'deadline' | 'disqualified';

export interface WinnerProps {
  readonly id: WinnerId;
  readonly organizationId: OrganizationId;
  /** Exactly one of `drawId` and `playId` is set. */
  readonly drawId: DrawId | null;
  readonly playId: InstantWinPlayId | null;
  readonly customerId: CustomerId;
  readonly prizeId: Prize['id'];
  readonly tierNo: number | null;
  readonly status: WinnerStatus;
  readonly announcedAt: Date;
  readonly claimDeadline: Date;
  readonly verifiedAt: Date | null;
  readonly verifiedBy: UserId | null;
  readonly claim: PrizeClaimDetails | null;
  readonly claimedAt: Date | null;
  readonly fulfilment: FulfilmentDetails | null;
  readonly fulfillingAt: Date | null;
  readonly deliveredAt: Date | null;
  readonly forfeitedAt: Date | null;
  readonly forfeitReason: string | null;
  readonly photoFileId: FileId | null;
  readonly testimonial: string | null;
  readonly photoOptIn: boolean;
  readonly version: number;
}

export interface NewWinner {
  readonly id: WinnerId;
  readonly organizationId: OrganizationId;
  readonly drawId: DrawId | null;
  readonly playId: InstantWinPlayId | null;
  readonly customerId: CustomerId;
  readonly prize: Prize;
  readonly tierNo: number | null;
  readonly announcedAt: Date;
}

export const TESTIMONIAL_MAX = 500;

function validAddress(a: DeliveryAddress): boolean {
  return (
    a.line1.trim().length > 0 &&
    a.city.trim().length > 0 &&
    /^[1-9][0-9]{5}$/.test(a.pincode.trim())
  );
}

/** Someone who won a prize, from announcement to hand-over. */
export class Winner {
  private readonly events = new EventCollector();

  private constructor(private props: WinnerProps) {}

  /** A new winner, announced now; emits `WinnerAnnounced`. */
  static announce(input: NewWinner): Winner {
    const winner = new Winner({
      id: input.id,
      organizationId: input.organizationId,
      drawId: input.drawId,
      playId: input.playId,
      customerId: input.customerId,
      prizeId: input.prize.id,
      tierNo: input.tierNo,
      status: 'notified',
      announcedAt: input.announcedAt,
      claimDeadline: input.prize.claimDeadline(input.announcedAt),
      verifiedAt: null,
      verifiedBy: null,
      claim: null,
      claimedAt: null,
      fulfilment: null,
      fulfillingAt: null,
      deliveredAt: null,
      forfeitedAt: null,
      forfeitReason: null,
      photoFileId: null,
      testimonial: null,
      photoOptIn: false,
      version: 1,
    });
    winner.events.record(
      pendingEvent('WinnerAnnounced', {
        organizationId: input.organizationId,
        drawId: input.drawId ?? input.playId ?? input.id,
        winnerId: input.id,
        customerId: input.customerId,
        prizeId: input.prize.id,
        prizeName: input.prize.name,
        claimDeadline: isoString(winner.props.claimDeadline),
      }),
    );
    return winner;
  }

  static rehydrate(props: WinnerProps): Winner {
    return new Winner(props);
  }

  get id(): WinnerId {
    return this.props.id;
  }

  get status(): WinnerStatus {
    return this.props.status;
  }

  get customerId(): CustomerId {
    return this.props.customerId;
  }

  get version(): number {
    return this.props.version;
  }

  private move(event: WinnerEvent, now: Date): Result<void, DomainError> {
    const next = winnerStatusMachine.transition(this.props.status, event);
    if (!next.ok) return next;
    this.props = { ...this.props, status: next.value };
    void now;
    return ok();
  }

  /** The business checked identity and eligibility. */
  verify(by: UserId, now: Date): Result<void, DomainError> {
    const moved = this.move('verify', now);
    if (!moved.ok) return moved;
    this.props = { ...this.props, verifiedAt: now, verifiedBy: by };
    return ok();
  }

  /** The winner chose delivery or pickup before the deadline; emits `PrizeClaimed`. */
  claimPrize(details: PrizeClaimDetails, prize: Prize, now: Date): Result<void, DomainError> {
    if (now.getTime() > this.props.claimDeadline.getTime()) {
      return err(
        EngagementErrors.ClaimDeadlinePassed({ deadline: isoString(this.props.claimDeadline) }),
      );
    }
    if (!prize.offers(details.method)) {
      return err(EngagementErrors.ClaimMethodUnavailable({ method: details.method }));
    }
    if (details.method === 'delivery' && !validAddress(details.address)) {
      return err(EngagementErrors.ClaimDetailsInvalid({ field: 'address' }));
    }
    if (details.method === 'pickup' && Number.isNaN(new Date(details.pickupAt).getTime())) {
      return err(EngagementErrors.ClaimDetailsInvalid({ field: 'pickupAt' }));
    }
    const moved = this.move('claim', now);
    if (!moved.ok) return moved;
    this.props = { ...this.props, claim: details, claimedAt: now };
    this.events.record(
      pendingEvent('PrizeClaimed', {
        organizationId: this.props.organizationId,
        winnerId: this.id,
        customerId: this.props.customerId,
        prizeId: this.props.prizeId,
        fulfilmentMethod: details.method,
        claimedAt: isoString(now),
      }),
    );
    return ok();
  }

  startFulfilment(details: FulfilmentDetails, now: Date): Result<void, DomainError> {
    const moved = this.move('start_fulfilment', now);
    if (!moved.ok) return moved;
    this.props = { ...this.props, fulfilment: details, fulfillingAt: now };
    return ok();
  }

  /** Handed over; emits `PrizeFulfilled` so accounting and inventory react. */
  markDelivered(prize: Prize, now: Date): Result<void, DomainError> {
    const moved = this.move('deliver', now);
    if (!moved.ok) return moved;
    this.props = { ...this.props, deliveredAt: now };
    const snapshot = prize.snapshot();
    this.events.record(
      pendingEvent('PrizeFulfilled', {
        organizationId: this.props.organizationId,
        winnerId: this.id,
        customerId: this.props.customerId,
        prizeId: this.props.prizeId,
        value: { amount: snapshot.value.amount.toString(), currency: snapshot.value.currency.code },
        costSource: snapshot.costSource,
        productId: snapshot.productId,
        fulfilledAt: isoString(now),
      }),
    );
    return ok();
  }

  /** Loses the prize; the caller names the alternate that takes it, if any. Emits `PrizeForfeited`. */
  forfeit(
    reason: ForfeitReason,
    detail: string | null,
    replacementWinnerId: WinnerId | null,
    now: Date,
  ): Result<void, DomainError> {
    if (reason === 'deadline' && !this.isPastDeadline(now)) {
      return err(EngagementErrors.ClaimDeadlinePassed({ reason: 'deadline not reached yet' }));
    }
    const moved = this.move('forfeit', now);
    if (!moved.ok) return moved;
    this.props = { ...this.props, forfeitedAt: now, forfeitReason: detail ?? reason };
    this.events.record(
      pendingEvent('PrizeForfeited', {
        organizationId: this.props.organizationId,
        winnerId: this.id,
        drawId: this.props.drawId,
        customerId: this.props.customerId,
        prizeId: this.props.prizeId,
        reason,
        replacementWinnerId,
        forfeitedAt: isoString(now),
      }),
    );
    return ok();
  }

  /** Unclaimed past the deadline (the `ForfeitExpiredPrizes` job looks for these). */
  isPastDeadline(now: Date): boolean {
    return (
      AWAITING_CLAIM.includes(this.props.status) &&
      now.getTime() > this.props.claimDeadline.getTime()
    );
  }

  /** The winner opts in (or out) of showing a photo and testimonial on the public wall. */
  setPublicity(
    optIn: boolean,
    photoFileId: FileId | null,
    testimonial: string | null,
  ): Result<void, DomainError> {
    if (this.props.status === 'forfeited') {
      return err(EngagementErrors.WinnerNotFound({ winnerId: this.id }));
    }
    const text = optionalText('testimonial', testimonial, TESTIMONIAL_MAX);
    if (!text.ok) return text;
    this.props = optIn
      ? { ...this.props, photoOptIn: true, photoFileId, testimonial: text.value }
      : { ...this.props, photoOptIn: false, photoFileId: null, testimonial: null };
    return ok();
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  snapshot(): WinnerProps {
    return { ...this.props };
  }
}

/** Free-text reason given by the business when disqualifying a winner at verification. */
export function disqualificationReason(text: string): Result<string, DomainError> {
  return requiredText('reason', text, 500);
}

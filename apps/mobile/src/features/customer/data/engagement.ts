import { type ActorContext, type AsyncResult, type MoneyJson } from '@pravah/kernel';
import { type InstantWinGame } from './rewards';

/**
 * What the customer screens read from engagement: lucky draws (public countdown, live reveal,
 * provably fair verification), the customer's entries and winnings, instant-win plays and loyalty.
 * Public draw data never carries the server seed before the draw completes.
 */

export const DRAW_STATUSES = [
  'draft',
  'scheduled',
  'committed',
  'running',
  'completed',
  'cancelled',
] as const;
export type DrawStatus = (typeof DRAW_STATUSES)[number];

export interface DrawSummary {
  readonly id: string;
  readonly organizationId: string;
  readonly businessName: string;
  readonly name: string;
  readonly status: DrawStatus;
  readonly scheduledAt: string | null;
  /** The signed-in customer's eligible entries (0 for visitors). */
  readonly myEntries: number;
  readonly topPrize: string | null;
}

export interface DrawTier {
  readonly tierNo: number;
  readonly name: string;
  readonly prizeName: string;
  readonly winnerCount: number;
}

export interface DrawResult {
  readonly rank: number;
  readonly tierNo: number;
  readonly prizeName: string;
  /** Masked ("Rahul S."). */
  readonly winnerName: string;
  readonly isAlternate: boolean;
}

export interface DrawPublic {
  readonly id: string;
  readonly organizationId: string;
  readonly businessName: string;
  readonly businessSlug: string;
  readonly name: string;
  readonly status: DrawStatus;
  readonly scheduledAt: string | null;
  readonly completedAt: string | null;
  readonly entryCount: number;
  readonly tiers: readonly DrawTier[];
  /** Published before the draw: `sha256(serverSeed)` and `sha256(sorted entry ids)`. */
  readonly seedCommitment: string | null;
  readonly entryListHash: string | null;
  /** The public entropy value announced in advance. */
  readonly entropy: string | null;
  /** Filled once completed. */
  readonly results: readonly DrawResult[];
  readonly myEntries: number;
}

/** The published proof; `checks` come from engagement's pure `verifyDraw` run on the device. */
export interface DrawVerification {
  readonly drawId: string;
  readonly algorithmVersion: string;
  readonly serverSeed: string;
  readonly seedCommitment: string;
  readonly entropy: string;
  readonly entryListHash: string;
  readonly entryCount: number;
  readonly winners: readonly DrawResult[];
  readonly checks: {
    readonly seedMatchesCommitment: boolean;
    readonly entryListMatches: boolean;
    readonly winnersReproduced: boolean;
  };
}

export const WINNER_STATUSES = [
  'notified',
  'verified',
  'claimed',
  'fulfilling',
  'delivered',
  'forfeited',
] as const;
export type WinnerStatus = (typeof WINNER_STATUSES)[number];

export const PRIZE_FULFILMENT_METHODS = ['pickup', 'delivery'] as const;
export type PrizeFulfilmentMethod = (typeof PRIZE_FULFILMENT_METHODS)[number];

export interface PickupSlot {
  readonly id: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly branchName: string;
}

export interface Winning {
  readonly id: string;
  readonly drawId: string;
  readonly drawName: string;
  readonly organizationId: string;
  readonly businessName: string;
  readonly prizeName: string;
  readonly prizeValue: MoneyJson | null;
  readonly status: WinnerStatus;
  readonly claimDeadline: string | null;
  readonly methods: readonly PrizeFulfilmentMethod[];
  readonly pickupSlots: readonly PickupSlot[];
  readonly fulfilmentNote: string | null;
  readonly announcedAt: string;
}

export interface PrizeAddressInput {
  readonly name: string;
  readonly phone: string;
  readonly line1: string;
  readonly line2: string | null;
  readonly city: string;
  readonly pincode: string;
  readonly stateCode: string | null;
}

export type PrizeClaimInput =
  | { readonly winnerId: string; readonly method: 'delivery'; readonly address: PrizeAddressInput }
  | { readonly winnerId: string; readonly method: 'pickup'; readonly pickupSlotId: string };

export interface DrawEntryGroup {
  readonly draw: DrawSummary;
  readonly entries: number;
}

export const PLAY_STATUSES = ['pending', 'played'] as const;
export type PlayStatus = (typeof PLAY_STATUSES)[number];

export interface PlaySegment {
  readonly label: string;
}

/** Decided on the server when the play was granted; the client only animates the reveal. */
export interface PlayOutcome {
  readonly won: boolean;
  readonly label: string;
  /** The wheel stops here (spin wheel); ignored for scratch cards. */
  readonly segmentIndex: number;
  readonly voucherId: string | null;
}

export interface InstantWinPlay {
  readonly id: string;
  readonly game: InstantWinGame;
  readonly status: PlayStatus;
  readonly businessName: string;
  readonly campaignName: string;
  readonly segments: readonly PlaySegment[];
  /** Present once played. */
  readonly outcome: PlayOutcome | null;
}

export interface LoyaltyTier {
  readonly key: string;
  readonly name: string;
  readonly threshold: number;
}

export interface LoyaltySummary {
  readonly organizationId: string;
  readonly businessName: string;
  readonly balance: number;
  readonly balanceValue: MoneyJson;
  readonly lifetimePoints: number;
  readonly tier: LoyaltyTier | null;
  readonly nextTier: LoyaltyTier | null;
  readonly expiringPoints: number;
  readonly expiringAt: string | null;
}

export const POINTS_ENTRY_KINDS = ['earn', 'redeem', 'expire', 'adjust', 'reverse'] as const;
export type PointsEntryKind = (typeof POINTS_ENTRY_KINDS)[number];

export interface PointsEntry {
  readonly id: string;
  readonly kind: PointsEntryKind;
  readonly delta: number;
  readonly balanceAfter: number;
  readonly description: string | null;
  readonly at: string;
}

export interface LoyaltyDetail extends LoyaltySummary {
  readonly tiers: readonly LoyaltyTier[];
  readonly history: readonly PointsEntry[];
}

/** Engagement use cases (draw pages are public; the rest need a session). */
export interface EngagementSource {
  listUpcomingDraws(
    input: Record<string, never>,
    ctx: ActorContext,
  ): AsyncResult<readonly DrawSummary[]>;
  listMyEntries(
    input: Record<string, never>,
    ctx: ActorContext,
  ): AsyncResult<readonly DrawEntryGroup[]>;
  getDraw(input: { readonly drawId: string }, ctx: ActorContext): AsyncResult<DrawPublic>;
  getDrawVerification(
    input: { readonly drawId: string },
    ctx: ActorContext,
  ): AsyncResult<DrawVerification>;
  listMyWinnings(input: Record<string, never>, ctx: ActorContext): AsyncResult<readonly Winning[]>;
  getWinning(input: { readonly winnerId: string }, ctx: ActorContext): AsyncResult<Winning>;
  claimPrize(input: PrizeClaimInput, ctx: ActorContext): AsyncResult<Winning>;
  getPlay(input: { readonly playId: string }, ctx: ActorContext): AsyncResult<InstantWinPlay>;
  /** Records the reveal; returns the play with its (pre-decided) outcome. */
  playInstantWin(input: { readonly playId: string }, ctx: ActorContext): AsyncResult<InstantWinPlay>;
  listLoyalty(input: Record<string, never>, ctx: ActorContext): AsyncResult<readonly LoyaltySummary[]>;
  getLoyalty(
    input: { readonly organizationId: string },
    ctx: ActorContext,
  ): AsyncResult<LoyaltyDetail>;
}

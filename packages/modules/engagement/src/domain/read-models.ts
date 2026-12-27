import { type CustomerId, type Money, type OrganizationId } from '@pravah/kernel';
import { type DrawCompliance } from './draw/compliance';
import { type DrawEntropy } from './draw/draw';
import { type DrawMode, type DrawStatus } from './draw/draw-status';
import { type EntrySource, type EntryStatus, type IneligibleReason } from './draw/entry';
import {
  type CampaignId,
  type DrawEntryId,
  type DrawId,
  type FileId,
  type InstantWinPlayId,
  type PrizeId,
  type WinnerId,
} from './ids';
import { type Game } from './instant-win/config';
import { type PlayStatus } from './instant-win/play';
import { type PointsLot } from './loyalty/lots';
import { type LoyaltyTierDefinition } from './loyalty/program';
import { type WinnerStatus } from './winner';

/** A draw as the public sees it. Never carries the server seed: that only appears in the proof. */
export interface DrawPublicView {
  readonly id: DrawId;
  readonly organizationId: OrganizationId;
  readonly organizationName: string;
  readonly campaignId: CampaignId;
  readonly name: string;
  readonly description: string | null;
  readonly status: DrawStatus;
  readonly mode: DrawMode;
  readonly scheduledAt: Date;
  readonly entriesCloseAt: Date;
  readonly entropy: DrawEntropy;
  readonly seedCommitmentHash: string | null;
  readonly committedEntryListHash: string | null;
  readonly entryListHash: string | null;
  readonly algorithmVersion: string;
  readonly compliance: DrawCompliance;
  readonly tiers: readonly {
    readonly tierNo: number;
    readonly name: string;
    readonly winnerCount: number;
    readonly prizeId: PrizeId;
    readonly prizeName: string;
    readonly prizeImageFileIds: readonly FileId[];
  }[];
  /** Eligible entries (tickets are weights) counted now, or committed at commit time. */
  readonly entryCount: number;
  readonly completedAt: Date | null;
  /** Masked winners (no alternates), only once completed. */
  readonly winners: readonly {
    readonly rank: number;
    readonly tierNo: number;
    readonly maskedName: string;
  }[];
}

/** One line of the public winners wall (from the `public_winners` view: masked columns only). */
export interface WallEntry {
  readonly winnerId: WinnerId;
  readonly organizationId: OrganizationId;
  readonly organizationName: string;
  readonly campaignId: CampaignId | null;
  readonly drawId: DrawId | null;
  readonly drawName: string | null;
  readonly prizeName: string;
  readonly tierNo: number | null;
  readonly maskedName: string;
  readonly maskedPhone: string | null;
  readonly announcedAt: Date;
  /** Present only when the winner opted in. */
  readonly photoFileId: FileId | null;
  readonly testimonial: string | null;
}

export interface WallQuery {
  readonly campaignId: CampaignId | null;
  readonly organizationId: OrganizationId | null;
  readonly limit: number;
  readonly cursor?: string | undefined;
}

/** A customer's entry across every business they are linked to. */
export interface MyEntryView {
  readonly entryId: DrawEntryId;
  readonly organizationId: OrganizationId;
  readonly organizationName: string;
  readonly campaignId: CampaignId;
  readonly drawId: DrawId | null;
  readonly drawName: string | null;
  readonly drawStatus: DrawStatus | null;
  readonly scheduledAt: Date | null;
  readonly source: EntrySource;
  readonly weight: number;
  readonly status: EntryStatus;
  readonly ineligibleReason: IneligibleReason | null;
  readonly createdAt: Date;
}

export interface MyPlayView {
  readonly playId: InstantWinPlayId;
  readonly organizationId: OrganizationId;
  readonly organizationName: string;
  readonly campaignId: CampaignId;
  readonly game: Game | null;
  readonly status: PlayStatus;
  readonly outcome: 'win' | 'lose' | null;
  readonly prizeName: string | null;
  readonly voucherValue: Money | null;
  readonly playedAt: Date | null;
  readonly createdAt: Date;
}

export interface MyWinningView {
  readonly winnerId: WinnerId;
  readonly organizationId: OrganizationId;
  readonly organizationName: string;
  readonly drawId: DrawId | null;
  readonly drawName: string | null;
  readonly prizeId: PrizeId;
  readonly prizeName: string;
  readonly fulfilmentMethods: readonly ('pickup' | 'delivery')[];
  readonly status: WinnerStatus;
  readonly claimDeadline: Date;
  readonly announcedAt: Date;
  readonly photoOptIn: boolean;
}

/** Loyalty with one business, from the customer's side. */
export interface MyLoyaltyView {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly balance: number;
  readonly lifetimePoints: number;
  readonly tierKey: string | null;
  readonly tiers: readonly LoyaltyTierDefinition[];
  readonly lots: readonly PointsLot[];
  readonly redeemValuePerPoint: Money;
  readonly isActive: boolean;
}

/** Cursor pages share this shape. */
export interface UserPageQuery {
  readonly limit: number;
  readonly cursor?: string | undefined;
}

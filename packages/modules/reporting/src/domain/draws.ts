import { type CustomerId, type OrganizationId } from '@pravah/kernel';

export const DRAW_STATUSES = ['scheduled', 'completed'] as const;
export type DrawStatus = (typeof DRAW_STATUSES)[number];

export type DrawChange =
  | {
      readonly kind: 'scheduled';
      readonly organizationId: OrganizationId;
      readonly drawId: string;
      readonly campaignId: string;
      readonly scheduledAt: Date;
      /** When the schedule was published; a later reschedule wins over an earlier one. */
      readonly at: Date;
    }
  | {
      readonly kind: 'completed';
      readonly organizationId: OrganizationId;
      readonly drawId: string;
      readonly campaignId: string;
      readonly completedAt: Date;
      readonly entryCount: number;
      readonly winnerCount: number;
    }
  | {
      readonly kind: 'entries';
      readonly organizationId: OrganizationId;
      readonly drawId: string;
      readonly campaignId: string;
      readonly customerId: CustomerId;
      readonly entries: number;
    };

export interface DrawState {
  readonly organizationId: OrganizationId;
  readonly drawId: string;
  readonly campaignId: string | null;
  /** `null` while only entries are known (`RewardGranted` arrived before `DrawScheduled`). */
  readonly status: DrawStatus | null;
  readonly scheduledAt: Date | null;
  readonly scheduleEventAt: Date | null;
  readonly completedAt: Date | null;
  /** Entries granted so far; replaced on display by the authoritative count once completed. */
  readonly liveEntries: number;
  readonly finalEntries: number | null;
  readonly participants: number;
  readonly winners: number;
}

export function emptyDraw(organizationId: OrganizationId, drawId: string): DrawState {
  return {
    organizationId,
    drawId,
    campaignId: null,
    status: null,
    scheduledAt: null,
    scheduleEventAt: null,
    completedAt: null,
    liveEntries: 0,
    finalEntries: null,
    participants: 0,
    winners: 0,
  };
}

/**
 * Merges a change. Completion is terminal: a schedule that arrives late never reopens a
 * completed draw. `newParticipant` says whether the store saw this customer for the first time.
 */
export function applyDrawChange(
  state: DrawState | null,
  change: DrawChange,
  newParticipant: boolean,
): DrawState {
  const base = state ?? emptyDraw(change.organizationId, change.drawId);
  const withCampaign = { ...base, campaignId: base.campaignId ?? change.campaignId };
  switch (change.kind) {
    case 'scheduled': {
      const newer =
        withCampaign.scheduleEventAt === null ||
        change.at.getTime() > withCampaign.scheduleEventAt.getTime();
      return {
        ...withCampaign,
        status: withCampaign.status === 'completed' ? 'completed' : 'scheduled',
        scheduledAt: newer ? change.scheduledAt : withCampaign.scheduledAt,
        scheduleEventAt: newer ? change.at : withCampaign.scheduleEventAt,
      };
    }
    case 'completed':
      return {
        ...withCampaign,
        status: 'completed',
        completedAt: change.completedAt,
        finalEntries: change.entryCount,
        winners: change.winnerCount,
      };
    case 'entries':
      return {
        ...withCampaign,
        liveEntries: withCampaign.liveEntries + change.entries,
        participants: withCampaign.participants + (newParticipant ? 1 : 0),
      };
  }
}

export function drawEntries(state: DrawState): number {
  return state.finalEntries ?? state.liveEntries;
}

export function isUpcomingDraw(state: DrawState, now: Date): boolean {
  return (
    state.status === 'scheduled' &&
    state.scheduledAt !== null &&
    state.scheduledAt.getTime() >= now.getTime()
  );
}

import { type CustomerId, type OrganizationId } from '@pravah/kernel';
import { shareBasisPoints } from './comparison';
import { supersedes } from './precedence';

/** Counters of the campaign funnel, each fed by exactly one event type. */
export const FUNNEL_COUNTERS = [
  'rewardsGranted',
  'issued',
  'claimsSubmitted',
  'claimed',
  'claimsRejected',
  'redeemed',
  'couponRedemptions',
  'expired',
  'revoked',
] as const;
export type FunnelCounter = (typeof FUNNEL_COUNTERS)[number];
export type FunnelCounters = Readonly<Record<FunnelCounter, number>>;

export function emptyFunnel(): FunnelCounters {
  return {
    rewardsGranted: 0,
    issued: 0,
    claimsSubmitted: 0,
    claimed: 0,
    claimsRejected: 0,
    redeemed: 0,
    couponRedemptions: 0,
    expired: 0,
    revoked: 0,
  };
}

export function addCounters(
  counters: FunnelCounters,
  increments: Partial<Record<FunnelCounter, number>>,
): FunnelCounters {
  const out: Record<FunnelCounter, number> = { ...counters };
  for (const key of FUNNEL_COUNTERS) out[key] += increments[key] ?? 0;
  return out;
}

/** The lifecycle states reporting hears about, in lifecycle order (the tie-break rank). */
export const CAMPAIGN_STATUSES = ['active', 'paused', 'ended'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export function campaignStatusRank(status: CampaignStatus): number {
  return CAMPAIGN_STATUSES.indexOf(status);
}

export interface CampaignStatusChange {
  readonly status: CampaignStatus;
  /** From `CampaignActivated`; `null` on pause and end. */
  readonly details: {
    readonly name: string;
    readonly templateKey: string | null;
    readonly startsAt: Date;
    readonly endsAt: Date | null;
  } | null;
}

/** Redemptions and reward cost per branch; key `none` for redemptions without a branch. */
export const NO_BRANCH_KEY = 'none';

export interface BranchPerformance {
  readonly redeemed: number;
  readonly rewardCost: bigint;
}

/** Everything one campaign event contributes; the store applies it atomically. */
export interface CampaignChange {
  readonly organizationId: OrganizationId;
  readonly campaignId: string;
  readonly at: Date;
  readonly status: CampaignStatusChange | null;
  readonly increments: Partial<Record<FunnelCounter, number>>;
  readonly rewardCost: bigint;
  readonly currency: string | null;
  readonly branch: { readonly key: string; readonly performance: BranchPerformance } | null;
  readonly participant: CustomerId | null;
  /** The invoice a voucher or coupon was redeemed on: its value is the attributed revenue. */
  readonly invoiceId: string | null;
}

export function campaignChange(
  base: Pick<CampaignChange, 'organizationId' | 'campaignId' | 'at'>,
  parts: Partial<Omit<CampaignChange, 'organizationId' | 'campaignId' | 'at'>>,
): CampaignChange {
  return {
    ...base,
    status: parts.status ?? null,
    increments: parts.increments ?? {},
    rewardCost: parts.rewardCost ?? 0n,
    currency: parts.currency ?? null,
    branch: parts.branch ?? null,
    participant: parts.participant ?? null,
    invoiceId: parts.invoiceId ?? null,
  };
}

/** Values recomputed from the link tables by the refresh job (and live for one campaign). */
export interface CampaignDerivedMetrics {
  readonly attributedRevenue: bigint;
  readonly newCustomers: number;
  readonly returningCustomers: number;
}

export interface CampaignState {
  readonly organizationId: OrganizationId;
  readonly campaignId: string;
  readonly name: string | null;
  readonly templateKey: string | null;
  readonly status: CampaignStatus | null;
  readonly statusAt: Date | null;
  readonly startsAt: Date | null;
  readonly endsAt: Date | null;
  readonly counters: FunnelCounters;
  readonly rewardCost: bigint;
  readonly currency: string | null;
  readonly byBranch: Readonly<Record<string, BranchPerformance>>;
  readonly derived: CampaignDerivedMetrics;
  readonly derivedAt: Date | null;
}

export function emptyCampaign(organizationId: OrganizationId, campaignId: string): CampaignState {
  return {
    organizationId,
    campaignId,
    name: null,
    templateKey: null,
    status: null,
    statusAt: null,
    startsAt: null,
    endsAt: null,
    counters: emptyFunnel(),
    rewardCost: 0n,
    currency: null,
    byBranch: {},
    derived: { attributedRevenue: 0n, newCustomers: 0, returningCustomers: 0 },
    derivedAt: null,
  };
}

/** Merges one change; counters add up (commutative), the status follows event time. */
export function applyCampaignChange(
  state: CampaignState | null,
  change: CampaignChange,
): CampaignState {
  const base = state ?? emptyCampaign(change.organizationId, change.campaignId);
  let next: CampaignState = {
    ...base,
    counters: addCounters(base.counters, change.increments),
    rewardCost: base.rewardCost + change.rewardCost,
    currency: base.currency ?? change.currency,
  };
  if (change.branch !== null) {
    const current = next.byBranch[change.branch.key] ?? { redeemed: 0, rewardCost: 0n };
    next = {
      ...next,
      byBranch: {
        ...next.byBranch,
        [change.branch.key]: {
          redeemed: current.redeemed + change.branch.performance.redeemed,
          rewardCost: current.rewardCost + change.branch.performance.rewardCost,
        },
      },
    };
  }
  const status = change.status;
  if (status !== null) {
    const wins =
      next.status === null ||
      next.statusAt === null ||
      supersedes(
        { at: change.at, rank: campaignStatusRank(status.status) },
        { at: next.statusAt, rank: campaignStatusRank(next.status) },
      );
    if (wins) next = { ...next, status: status.status, statusAt: change.at };
    if (status.details !== null && (wins || next.name === null)) {
      next = {
        ...next,
        name: status.details.name,
        templateKey: status.details.templateKey,
        startsAt: status.details.startsAt,
        endsAt: status.details.endsAt,
      };
    }
  }
  return next;
}

/** Redeemed ÷ issued, in basis points; `null` before anything was issued. */
export function redemptionRateBasisPoints(state: CampaignState): bigint | null {
  return shareBasisPoints(BigInt(state.counters.redeemed), BigInt(state.counters.issued));
}

/** (attributed revenue − reward cost) ÷ reward cost, in basis points; `null` while nothing cost. */
export function roiBasisPoints(attributedRevenue: bigint, rewardCost: bigint): bigint | null {
  return rewardCost === 0n ? null : shareBasisPoints(attributedRevenue - rewardCost, rewardCost);
}

/**
 * A participant is new when the business created their customer record on or after the campaign
 * started (`CustomerCreated`), returning otherwise, including customers created before reporting
 * existed (no record seen).
 */
export function classifyParticipants(
  participants: readonly CustomerId[],
  createdAt: (customerId: CustomerId) => Date | null,
  since: Date | null,
): { readonly newCustomers: number; readonly returningCustomers: number } {
  let newCustomers = 0;
  for (const customerId of participants) {
    const created = createdAt(customerId);
    if (since !== null && created !== null && created.getTime() >= since.getTime())
      newCustomers += 1;
  }
  return { newCustomers, returningCustomers: participants.length - newCustomers };
}

/** The three funnel stages charted on the analytics page. */
export function funnelStages(
  counters: FunnelCounters,
): readonly { readonly stage: 'issued' | 'claimed' | 'redeemed'; readonly count: number }[] {
  return [
    { stage: 'issued', count: counters.issued },
    { stage: 'claimed', count: counters.claimed },
    { stage: 'redeemed', count: counters.redeemed },
  ];
}

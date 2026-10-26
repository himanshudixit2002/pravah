import { type OrganizationId } from '@pravah/kernel';
import { type CampaignId } from './types';

/** Trending counts reward grants of the last seven days. */
export const TRENDING_WINDOW_MS = 7 * 86_400_000;

export const OFFER_END_REASONS = [
  'schedule',
  'budget_exhausted',
  'issuance_cap',
  'manual',
  'paused',
] as const;
export type OfferEndReason = (typeof OFFER_END_REASONS)[number];

/** A campaign mirrored from rewards events (`live_offers`): the marketplace's public copy. */
export interface LiveOffer {
  readonly campaignId: CampaignId;
  readonly organizationId: OrganizationId;
  readonly title: string;
  readonly summary: string | null;
  /** The rewards template key, or `campaign` for blank campaigns. */
  readonly type: string;
  readonly startsAt: Date;
  readonly endsAt: Date | null;
  readonly isActive: boolean;
  readonly endReason: OfferEndReason | null;
  /** Reward grants in the trending window, refreshed on every grant. */
  readonly recentGrants: number;
  readonly updatedAt: Date;
}

export interface CampaignActivation {
  readonly organizationId: string;
  readonly campaignId: string;
  readonly name: string;
  readonly templateKey: string | null;
  readonly startsAt: string;
  readonly endsAt: string | null;
}

/** `tiered_spend` → "Tiered spend": a plain summary until the rewards module describes campaigns. */
export function summarizeTemplate(templateKey: string | null): string | null {
  if (templateKey === null || templateKey.trim().length === 0) return null;
  const words = templateKey.trim().replace(/[_-]+/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function offerFromActivation(
  payload: CampaignActivation,
  previous: LiveOffer | null,
  at: Date,
): LiveOffer {
  return {
    campaignId: payload.campaignId as CampaignId,
    organizationId: payload.organizationId as OrganizationId,
    title: payload.name.trim().length > 0 ? payload.name.trim() : 'Offer',
    summary: summarizeTemplate(payload.templateKey),
    type: payload.templateKey ?? 'campaign',
    startsAt: new Date(payload.startsAt),
    endsAt: payload.endsAt === null ? null : new Date(payload.endsAt),
    isActive: true,
    endReason: null,
    recentGrants: previous?.recentGrants ?? 0,
    updatedAt: at,
  };
}

/** Live: active, started and not past its end. */
export function isLive(
  offer: Pick<LiveOffer, 'isActive' | 'startsAt' | 'endsAt'>,
  now: Date,
): boolean {
  return (
    offer.isActive &&
    offer.startsAt.getTime() <= now.getTime() &&
    (offer.endsAt === null || offer.endsAt.getTime() > now.getTime())
  );
}

/** Live campaigns first by soonest end (countdowns), open-ended last. */
export function compareByEnding(a: LiveOffer, b: LiveOffer): number {
  const aEnd = a.endsAt?.getTime() ?? Number.POSITIVE_INFINITY;
  const bEnd = b.endsAt?.getTime() ?? Number.POSITIVE_INFINITY;
  return aEnd - bEnd || a.campaignId.localeCompare(b.campaignId);
}

export function compareByTrending(a: LiveOffer, b: LiveOffer): number {
  return (
    b.recentGrants - a.recentGrants ||
    b.startsAt.getTime() - a.startsAt.getTime() ||
    a.campaignId.localeCompare(b.campaignId)
  );
}

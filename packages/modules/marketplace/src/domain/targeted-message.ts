import {
  err,
  ok,
  type CustomerId,
  type DomainError,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type DeliverySummary } from './announcement';
import { MarketplaceErrors } from './errors';

/** SPEC: targeted messages respect frequency caps: at most two per customer per week. */
export const TARGETED_MESSAGE_WEEKLY_CAP = 2;
export const TARGETED_MESSAGE_WINDOW_MS = 7 * 86_400_000;
/**
 * One targeted message per segment per hour. Besides limiting bursts, it keeps the notifications
 * audience lookup exact: within the window a segment has exactly one latest message (ADR-0126).
 */
export const SEGMENT_COOLDOWN_MS = 60 * 60_000;

/** A segment member as the consent and cap checks see it. */
export interface AudienceCandidate {
  readonly customerId: CustomerId;
  /** The platform account the customer linked; notifications reach accounts only. */
  readonly userId: UserId | null;
  readonly marketingConsent: boolean;
}

export interface Recipient {
  readonly customerId: CustomerId;
  readonly userId: UserId;
}

export interface RecipientSelection {
  readonly recipients: readonly Recipient[];
  readonly summary: DeliverySummary;
}

export function capWindowStart(now: Date): Date {
  return new Date(now.getTime() - TARGETED_MESSAGE_WINDOW_MS);
}

/**
 * Consent first, then a linked account, then the weekly cap (targeted messages already sent to the
 * customer by this business in the last seven days). Mirrored by `marketplace_publish_announcement`.
 */
export function selectRecipients(
  candidates: readonly AudienceCandidate[],
  sentInWindow: ReadonlyMap<CustomerId, number>,
  cap = TARGETED_MESSAGE_WEEKLY_CAP,
): RecipientSelection {
  const recipients: Recipient[] = [];
  const seen = new Set<CustomerId>();
  let noConsent = 0;
  let notLinked = 0;
  let capped = 0;
  for (const candidate of candidates) {
    if (seen.has(candidate.customerId)) continue;
    seen.add(candidate.customerId);
    if (!candidate.marketingConsent) noConsent += 1;
    else if (candidate.userId === null) notLinked += 1;
    else if ((sentInWindow.get(candidate.customerId) ?? 0) >= cap) capped += 1;
    else recipients.push({ customerId: candidate.customerId, userId: candidate.userId });
  }
  return {
    recipients,
    summary: {
      candidates: seen.size,
      recipients: recipients.length,
      skippedNoConsent: noConsent,
      skippedNotLinked: notLinked,
      skippedCapped: capped,
    },
  };
}

/** Followers opted in by following: everyone is reached, nobody is capped. */
export function followerSummary(followers: number): DeliverySummary {
  return {
    candidates: followers,
    recipients: followers,
    skippedNoConsent: 0,
    skippedNotLinked: 0,
    skippedCapped: 0,
  };
}

/** Refuses a second message to the same segment within the cooldown. */
export function checkSegmentCooldown(
  lastPublishedAt: Date | null,
  now: Date,
): Result<void, DomainError> {
  if (lastPublishedAt === null) return ok();
  const nextAllowed = lastPublishedAt.getTime() + SEGMENT_COOLDOWN_MS;
  return now.getTime() >= nextAllowed
    ? ok()
    : err(MarketplaceErrors.SegmentCooldown({ retryAfter: new Date(nextAllowed).toISOString() }));
}

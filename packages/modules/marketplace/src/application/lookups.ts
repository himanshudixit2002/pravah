import { type AsyncResult, type OrganizationId, type UserId } from '@pravah/kernel';
import { type FollowerLookup, type SegmentAudienceLookup } from '@pravah/notifications';
import { type FollowRepository, type TargetedMessageLog } from '../domain/ports';

/**
 * The notifications module's `FollowerLookup`: every follower of a business receives its
 * follower announcements (following is the opt-in, so no consent or cap applies).
 */
export class MarketplaceFollowerLookup implements FollowerLookup {
  constructor(private readonly follows: FollowRepository) {}

  findFollowerUserIds(organizationId: OrganizationId): AsyncResult<readonly UserId[]> {
    return this.follows.followerUserIds(organizationId);
  }
}

/**
 * The notifications module's `SegmentAudienceLookup`: the accounts the latest targeted message to
 * the segment was sent to, as decided at publish time (consent, linked account, weekly cap), so
 * notifications never widens the audience marketplace chose (ADR-0126).
 */
export class MarketplaceSegmentAudienceLookup implements SegmentAudienceLookup {
  constructor(private readonly log: TargetedMessageLog) {}

  findSegmentUserIds(
    organizationId: OrganizationId,
    segmentId: string,
  ): AsyncResult<readonly UserId[]> {
    return this.log.latestRecipients(organizationId, segmentId);
  }
}

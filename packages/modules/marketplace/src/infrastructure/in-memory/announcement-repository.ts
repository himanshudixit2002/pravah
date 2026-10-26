import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Page,
  type PageRequest,
  type Result,
  type UserId,
} from '@pravah/kernel';
import {
  Announcement,
  isDue,
  isPublic,
  type AnnouncementProps,
  type DeliverySummary,
} from '../../domain/announcement';
import { MarketplaceErrors } from '../../domain/errors';
import {
  type AnnouncementListOptions,
  type AnnouncementRepository,
  type PublicAnnouncement,
  type TargetedAudienceSource,
} from '../../domain/ports';
import {
  capWindowStart,
  checkSegmentCooldown,
  followerSummary,
  selectRecipients,
} from '../../domain/targeted-message';
import { type AnnouncementId, type SegmentId } from '../../domain/types';
import { keysetPage, mapPage, timeKey } from './paging';
import { type InMemoryMarketplaceStore } from './store';

/**
 * Announcements in memory. `publish` is the same unit of work as `marketplace_publish_announcement`:
 * state check, segment cooldown, consent and the weekly cap through the pure domain rules, the
 * message log and the delivery summary.
 */
export class InMemoryAnnouncementRepository implements AnnouncementRepository {
  constructor(
    private readonly store: InMemoryMarketplaceStore,
    private readonly audience: TargetedAudienceSource,
  ) {}

  insert(announcement: Announcement): AsyncResult<Announcement> {
    const p = announcement.props;
    if (this.store.announcements.has(p.id))
      return Promise.resolve(err(CommonErrors.Conflict({ record: 'announcement' })));
    this.store.announcements.set(p.id, p);
    return Promise.resolve(ok(Announcement.rehydrate(p)));
  }

  save(announcement: Announcement): AsyncResult<Announcement> {
    const p = announcement.props;
    const stored = this.store.announcements.get(p.id);
    if (stored?.organizationId !== p.organizationId) {
      return Promise.resolve(err(MarketplaceErrors.AnnouncementNotFound({ announcementId: p.id })));
    }
    if (stored.version !== p.version) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'announcement',
            actual: stored.version,
            expected: p.version,
          }),
        ),
      );
    }
    if (stored.status === 'published') {
      return Promise.resolve(
        err(CommonErrors.InvalidStateTransition({ from: 'published', event: 'save' })),
      );
    }
    const next: AnnouncementProps = {
      ...p,
      version: stored.version + 1,
      updatedAt: this.store.clock.now(),
    };
    this.store.announcements.set(p.id, next);
    return Promise.resolve(ok(Announcement.rehydrate(next)));
  }

  findById(organizationId: OrganizationId, id: AnnouncementId): AsyncResult<Announcement | null> {
    const stored = this.store.announcements.get(id);
    return Promise.resolve(
      ok(stored?.organizationId === organizationId ? Announcement.rehydrate(stored) : null),
    );
  }

  list(
    organizationId: OrganizationId,
    options: AnnouncementListOptions,
  ): AsyncResult<Page<Announcement>> {
    const rows = [...this.store.announcements.values()]
      .filter(
        (a) =>
          a.organizationId === organizationId &&
          (options.status === undefined || a.status === options.status),
      )
      .map((a) => ({ item: a, key: timeKey(a.createdAt), id: a.id }));
    return Promise.resolve(
      ok(mapPage(keysetPage(rows, 'newest', options.page), (a) => Announcement.rehydrate(a))),
    );
  }

  async publish(announcement: Announcement): AsyncResult<Announcement> {
    const p = announcement.props;
    const stored = this.store.announcements.get(p.id);
    if (stored?.organizationId !== p.organizationId) {
      return err(MarketplaceErrors.AnnouncementNotFound({ announcementId: p.id }));
    }
    if (stored.status === 'published') {
      return err(CommonErrors.InvalidStateTransition({ from: 'published', event: 'publish' }));
    }
    if (stored.version !== p.version) {
      return err(
        CommonErrors.Conflict({
          record: 'announcement',
          actual: stored.version,
          expected: p.version,
        }),
      );
    }
    const now = p.publishedAt ?? this.store.clock.now();
    const delivery =
      p.audience === 'segment' && p.segmentId !== null
        ? await this.deliverToSegment(p, p.segmentId, now)
        : ok(followerSummary(this.store.followerCount(p.organizationId)));
    if (!delivery.ok) return delivery;
    const next: AnnouncementProps = {
      ...p,
      status: 'published',
      publishedAt: now,
      delivery: delivery.value,
      version: stored.version + 1,
      updatedAt: now,
    };
    this.store.announcements.set(p.id, next);
    return ok(Announcement.rehydrate(next));
  }

  private async deliverToSegment(
    p: AnnouncementProps,
    segmentId: SegmentId,
    now: Date,
  ): Promise<Result<DeliverySummary, DomainError>> {
    const last = [...this.store.announcements.values()]
      .filter(
        (a) =>
          a.organizationId === p.organizationId &&
          a.segmentId === segmentId &&
          a.publishedAt !== null,
      )
      .map((a) => a.publishedAt?.getTime() ?? 0)
      .sort((a, b) => b - a)[0];
    const cooldown = checkSegmentCooldown(last === undefined ? null : new Date(last), now);
    if (!cooldown.ok) return cooldown;
    const candidates = await this.audience.candidates(p.organizationId, segmentId);
    if (!candidates.ok) return candidates;
    if (candidates.value === null) return err(MarketplaceErrors.SegmentNotFound({ segmentId }));
    const since = capWindowStart(now).getTime();
    const sent = new Map<CustomerId, number>();
    for (const row of this.store.messageLog) {
      if (row.organizationId === p.organizationId && row.sentAt.getTime() > since) {
        sent.set(row.customerId, (sent.get(row.customerId) ?? 0) + 1);
      }
    }
    const selection = selectRecipients(candidates.value, sent);
    for (const recipient of selection.recipients) {
      this.store.messageLog.push({
        organizationId: p.organizationId,
        customerId: recipient.customerId,
        userId: recipient.userId,
        announcementId: p.id,
        segmentId,
        sentAt: now,
      });
    }
    return ok(selection.summary);
  }

  listDue(now: Date, limit: number): AsyncResult<Announcement[]> {
    const due = [...this.store.announcements.values()]
      .filter((a) => isDue(a, now))
      .sort(
        (a, b) =>
          (a.scheduledFor?.getTime() ?? 0) - (b.scheduledFor?.getTime() ?? 0) ||
          a.id.localeCompare(b.id),
      );
    return Promise.resolve(ok(due.slice(0, limit).map((a) => Announcement.rehydrate(a))));
  }

  listPublic(
    organizationId: OrganizationId,
    page: PageRequest,
  ): AsyncResult<Page<PublicAnnouncement>> {
    return Promise.resolve(ok(this.publicPage((a) => a.organizationId === organizationId, page)));
  }

  feedForUser(userId: UserId, page: PageRequest): AsyncResult<Page<PublicAnnouncement>> {
    const followed = new Set(
      [...this.store.follows.values()]
        .filter((f) => f.userId === userId)
        .map((f) => f.organizationId as string),
    );
    return Promise.resolve(ok(this.publicPage((a) => followed.has(a.organizationId), page)));
  }

  private publicPage(
    include: (a: AnnouncementProps) => boolean,
    page: PageRequest,
  ): Page<PublicAnnouncement> {
    const rows = [...this.store.announcements.values()].flatMap((a) => {
      const business = this.store.listedEntry(a.organizationId);
      if (!isPublic(a) || !include(a) || business === null || a.publishedAt === null) return [];
      const item: PublicAnnouncement = {
        id: a.id,
        organizationId: a.organizationId,
        businessSlug: business.slug,
        businessName: business.displayName,
        businessLogoFileId: business.logoFileId,
        title: a.title,
        body: a.body,
        mediaFileIds: a.mediaFileIds,
        publishedAt: a.publishedAt,
      };
      return [{ item, key: timeKey(a.publishedAt), id: a.id }];
    });
    return mapPage(keysetPage(rows, 'newest', page), (a) => a);
  }
}

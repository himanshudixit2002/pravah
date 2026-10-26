import {
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { MarketplaceErrors } from './errors';
import { EventCollector, pendingEvent, type PendingEvent } from './pending-event';
import { defineStateMachine } from './state-machine';
import {
  MARKETPLACE_LIMITS,
  type AnnouncementId,
  type Audience,
  type FileId,
  type SegmentId,
} from './types';
import { requiredText, uniqueIds } from './validation';

export const ANNOUNCEMENT_STATUSES = ['draft', 'scheduled', 'published'] as const;
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];
export type AnnouncementEvent = 'schedule' | 'unschedule' | 'publish';

export const announcementStatusMachine = defineStateMachine<AnnouncementStatus, AnnouncementEvent>({
  draft: { schedule: 'scheduled', publish: 'published' },
  scheduled: { unschedule: 'draft', publish: 'published' },
  published: {},
});

/** Who was reached when the announcement went out (consent and caps apply to segments only). */
export interface DeliverySummary {
  /** Followers, or segment members, considered. */
  readonly candidates: number;
  readonly recipients: number;
  readonly skippedNoConsent: number;
  readonly skippedNotLinked: number;
  readonly skippedCapped: number;
}

export interface AnnouncementProps {
  readonly id: AnnouncementId;
  readonly organizationId: OrganizationId;
  readonly title: string;
  readonly body: string;
  readonly mediaFileIds: readonly FileId[];
  readonly audience: Audience;
  /** Set exactly when `audience = 'segment'`. */
  readonly segmentId: SegmentId | null;
  readonly status: AnnouncementStatus;
  readonly scheduledFor: Date | null;
  readonly publishedAt: Date | null;
  readonly delivery: DeliverySummary | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
}

export interface NewAnnouncement {
  readonly id: AnnouncementId;
  readonly organizationId: OrganizationId;
  readonly title: string;
  readonly body: string;
  readonly mediaFileIds?: readonly string[] | undefined;
  readonly audience: Audience;
  readonly segmentId?: string | null | undefined;
  readonly createdBy: UserId | null;
  readonly now: Date;
}

export interface AnnouncementContentPatch {
  readonly title?: string | undefined;
  readonly body?: string | undefined;
  readonly mediaFileIds?: readonly string[] | undefined;
  readonly audience?: Audience | undefined;
  readonly segmentId?: string | null | undefined;
}

interface Content {
  readonly title: string;
  readonly body: string;
  readonly mediaFileIds: FileId[];
  readonly audience: Audience;
  readonly segmentId: SegmentId | null;
}

function validateContent(input: {
  title: string;
  body: string;
  mediaFileIds: readonly string[];
  audience: Audience;
  segmentId: string | null;
}): Result<Content, DomainError> {
  const title = requiredText('title', input.title, MARKETPLACE_LIMITS.announcementTitleMax);
  if (!title.ok) return title;
  const body = requiredText('body', input.body, MARKETPLACE_LIMITS.announcementBodyMax);
  if (!body.ok) return body;
  const media = uniqueIds<FileId>(
    'mediaFileIds',
    input.mediaFileIds,
    MARKETPLACE_LIMITS.announcementMediaMax,
  );
  if (!media.ok) return media;
  if (input.audience === 'segment') {
    if (input.segmentId === null) return err(MarketplaceErrors.SegmentRequired());
    const segment = uniqueIds<SegmentId>('segmentId', [input.segmentId], 1);
    if (!segment.ok) return segment;
    return ok({
      title: title.value,
      body: body.value,
      mediaFileIds: media.value,
      audience: 'segment',
      segmentId: segment.value[0] ?? null,
    });
  }
  return ok({
    title: title.value,
    body: body.value,
    mediaFileIds: media.value,
    audience: 'followers',
    segmentId: null,
  });
}

/**
 * An update a business posts: to its followers (public on the storefront once published) or to one
 * CRM segment as a targeted message (consent and frequency caps apply when it is published).
 * draft → scheduled → published, with `unschedule` back to draft; published is final.
 */
export class Announcement {
  private readonly events = new EventCollector();

  private constructor(private state: AnnouncementProps) {}

  static create(input: NewAnnouncement): Result<Announcement, DomainError> {
    const content = validateContent({
      title: input.title,
      body: input.body,
      mediaFileIds: input.mediaFileIds ?? [],
      audience: input.audience,
      segmentId: input.segmentId ?? null,
    });
    if (!content.ok) return content;
    return ok(
      new Announcement({
        id: input.id,
        organizationId: input.organizationId,
        ...content.value,
        status: 'draft',
        scheduledFor: null,
        publishedAt: null,
        delivery: null,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
        createdBy: input.createdBy,
      }),
    );
  }

  static rehydrate(props: AnnouncementProps): Announcement {
    return new Announcement(props);
  }

  get props(): AnnouncementProps {
    return this.state;
  }

  get id(): AnnouncementId {
    return this.state.id;
  }

  get status(): AnnouncementStatus {
    return this.state.status;
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  /** Content edits are allowed on drafts only (a scheduled one is unscheduled first). */
  edit(patch: AnnouncementContentPatch, now: Date): Result<void, DomainError> {
    if (this.state.status !== 'draft') {
      return err(MarketplaceErrors.AnnouncementNotEditable({ status: this.state.status }));
    }
    const audience = patch.audience ?? this.state.audience;
    const content = validateContent({
      title: patch.title ?? this.state.title,
      body: patch.body ?? this.state.body,
      mediaFileIds: patch.mediaFileIds ?? this.state.mediaFileIds,
      audience,
      segmentId:
        audience === 'followers'
          ? null
          : patch.segmentId === undefined
            ? this.state.segmentId
            : patch.segmentId,
    });
    if (!content.ok) return content;
    this.state = { ...this.state, ...content.value, updatedAt: now };
    return ok();
  }

  /** Future times only, at most 90 days ahead. */
  schedule(at: Date, now: Date): Result<void, DomainError> {
    const next = announcementStatusMachine.transition(this.state.status, 'schedule');
    if (!next.ok) return next;
    if (at.getTime() <= now.getTime()) return err(MarketplaceErrors.ScheduleInPast());
    const horizon = now.getTime() + MARKETPLACE_LIMITS.scheduleHorizonDays * 86_400_000;
    if (at.getTime() > horizon) return err(MarketplaceErrors.ScheduleTooFar());
    this.state = { ...this.state, status: next.value, scheduledFor: at, updatedAt: now };
    return ok();
  }

  unschedule(now: Date): Result<void, DomainError> {
    const next = announcementStatusMachine.transition(this.state.status, 'unschedule');
    if (!next.ok) return next;
    this.state = { ...this.state, status: next.value, scheduledFor: null, updatedAt: now };
    return ok();
  }

  /**
   * Publishes now (a scheduled announcement may also go out early) and records
   * `AnnouncementPublished`. Who receives a segment message is decided by the repository's unit of
   * work (consent, frequency cap, segment cooldown), which also stores the delivery summary.
   */
  publish(now: Date): Result<void, DomainError> {
    const next = announcementStatusMachine.transition(this.state.status, 'publish');
    if (!next.ok) return next;
    this.state = { ...this.state, status: next.value, publishedAt: now, updatedAt: now };
    this.events.record(
      pendingEvent('AnnouncementPublished', {
        organizationId: this.state.organizationId,
        announcementId: this.state.id,
        title: this.state.title,
        publishedAt: now.toISOString(),
        audience: this.state.audience,
        segmentId: this.state.segmentId,
      }),
    );
    return ok();
  }
}

/** Scheduled and due: what the publishing job picks up. */
export function isDue(
  props: Pick<AnnouncementProps, 'status' | 'scheduledFor'>,
  now: Date,
): boolean {
  return (
    props.status === 'scheduled' &&
    props.scheduledFor !== null &&
    props.scheduledFor.getTime() <= now.getTime()
  );
}

/** Public on the storefront and in followers' feeds: published follower announcements only. */
export function isPublic(props: Pick<AnnouncementProps, 'status' | 'audience'>): boolean {
  return props.status === 'published' && props.audience === 'followers';
}

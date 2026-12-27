import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type Page } from './rewards';

/**
 * Announcements belong to the marketplace module (`CreateAnnouncement`, `ScheduleAnnouncement`,
 * `PublishAnnouncement`, consent and frequency caps for segment audiences). It exports no public
 * API yet; an adapter fills this interface in `data/services.ts` when it does. Media attachments
 * are composed on the web dashboard, which holds the upload flow.
 */

export type AnnouncementStatus = 'draft' | 'scheduled' | 'published';
export type AnnouncementAudience = 'followers' | 'segment';

export interface AnnouncementDto {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly audience: AnnouncementAudience;
  readonly segmentName: string | null;
  readonly status: AnnouncementStatus;
  readonly scheduledFor: string | null;
  readonly publishedAt: string | null;
  readonly createdAt: string;
}

export interface ComposeAnnouncementInput {
  readonly idempotencyKey: string;
  readonly title: string;
  readonly body: string;
  readonly audience: AnnouncementAudience;
  /** Required for a segment audience (a customers segment). */
  readonly segmentId: string | null;
  /** ISO instant; null publishes now. */
  readonly scheduledFor: string | null;
}

export interface AnnouncementsGateway {
  list(
    input: { readonly cursor: string | null },
    ctx: ActorContext,
  ): AsyncResult<Page<AnnouncementDto>>;
  /** Creates the announcement and publishes it now or schedules it. */
  publish(input: ComposeAnnouncementInput, ctx: ActorContext): AsyncResult<AnnouncementDto>;
}

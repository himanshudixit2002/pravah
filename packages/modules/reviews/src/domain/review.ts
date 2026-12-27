import {
  CommonErrors,
  err,
  ok,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { ReviewErrors } from './errors';
import { EventCollector, pendingEvent, type PendingEvent } from './pending-event';
import {
  applyContentPatch,
  sameContent,
  type ReviewContent,
  type ReviewContentPatch,
} from './review-content';
import { moderationEvent, reviewStatusMachine, type ModerationAction } from './review-status';
import {
  DAY_MS,
  EDIT_WINDOW_DAYS,
  MAX_EDITS,
  type RemovedReason,
  type ReviewId,
  type ReviewStatus,
  type SubjectType,
} from './types';
import { type VerifiedPurchase } from './verified-purchase';

/** One superseded version, kept when an author edits (newest last). */
export interface ReviewEdit extends ReviewContent {
  /** When this version was replaced by the next one. */
  readonly replacedAt: Date;
}

export interface ReviewProps extends ReviewContent {
  readonly id: ReviewId;
  readonly organizationId: OrganizationId;
  readonly subjectType: SubjectType;
  readonly subjectId: string;
  readonly userId: UserId;
  /** The reviewer's customer record at the business, when their account is linked to one. */
  readonly customerId: CustomerId | null;
  readonly invoiceId: string | null;
  readonly verifiedPurchase: boolean;
  readonly status: ReviewStatus;
  readonly removedReason: RemovedReason | null;
  readonly removedAt: Date | null;
  readonly moderationReason: string | null;
  readonly moderatedBy: string | null;
  readonly moderatedAt: Date | null;
  readonly editedAt: Date | null;
  readonly editHistory: readonly ReviewEdit[];
  readonly helpfulCount: number;
  /** Content version: bumps on edits and status changes, never on helpful votes. */
  readonly version: number;
  readonly postedAt: Date;
  readonly updatedAt: Date;
}

export interface NewReview {
  readonly id: ReviewId;
  readonly organizationId: OrganizationId;
  readonly subjectType: SubjectType;
  readonly subjectId: string;
  readonly userId: UserId;
  readonly customerId: CustomerId | null;
  readonly content: ReviewContent;
  /** The checked purchase behind the verified badge, if the reviewer linked an invoice. */
  readonly purchase: VerifiedPurchase | null;
  readonly at: Date;
}

export interface Change {
  /** False when the call asked for the state the review is already in (idempotent no-op). */
  readonly changed: boolean;
}

/**
 * A customer's rating and words about a business or one of its products. One live review per
 * reviewer and subject; editable by its author for 30 days with every edit kept; hidden, restored
 * or removed by platform moderation; deleted (removed) by its author at any time.
 */
export class Review {
  private readonly events = new EventCollector();

  private constructor(private state: ReviewProps) {}

  /** A newly posted, visible review. Records `ReviewPosted`. */
  static post(input: NewReview): Review {
    const purchase = input.purchase;
    const review = new Review({
      id: input.id,
      organizationId: input.organizationId,
      subjectType: input.subjectType,
      subjectId: input.subjectId.toLowerCase(),
      userId: input.userId,
      customerId: purchase?.customerId ?? input.customerId,
      ...input.content,
      invoiceId: purchase?.invoiceId ?? null,
      verifiedPurchase: purchase !== null,
      status: 'visible',
      removedReason: null,
      removedAt: null,
      moderationReason: null,
      moderatedBy: null,
      moderatedAt: null,
      editedAt: null,
      editHistory: [],
      helpfulCount: 0,
      version: 1,
      postedAt: input.at,
      updatedAt: input.at,
    });
    review.events.record(review.postedEvent());
    return review;
  }

  static rehydrate(props: ReviewProps): Review {
    return new Review(props);
  }

  get props(): ReviewProps {
    return this.state;
  }

  get id(): ReviewId {
    return this.state.id;
  }

  get content(): ReviewContent {
    const { rating, title, body, photoFileIds } = this.state;
    return { rating, title, body, photoFileIds };
  }

  isAuthor(userId: UserId | string): boolean {
    return this.state.userId === userId;
  }

  /** The last moment the author may edit: 30 days after posting. */
  editableUntil(): Date {
    return new Date(this.state.postedAt.getTime() + EDIT_WINDOW_DAYS * DAY_MS);
  }

  editsRemaining(): number {
    return Math.max(MAX_EDITS - this.state.editHistory.length, 0);
  }

  /** Whether an edit at `at` is allowed (published, inside the window, under the edit cap). */
  canEdit(at: Date): Result<void, DomainError> {
    if (this.state.status !== 'visible') {
      return err(ReviewErrors.NotEditable({ reviewId: this.state.id, status: this.state.status }));
    }
    if (at.getTime() > this.editableUntil().getTime()) {
      return err(
        ReviewErrors.EditWindowClosed({
          reviewId: this.state.id,
          editableUntil: this.editableUntil().toISOString(),
        }),
      );
    }
    if (this.editsRemaining() === 0) {
      return err(ReviewErrors.EditLimitReached({ reviewId: this.state.id, maxEdits: MAX_EDITS }));
    }
    return ok();
  }

  /**
   * Replaces the content the patch names and pushes the previous version onto the history. A patch
   * that changes nothing is a no-op: no history entry, no version bump.
   */
  edit(patch: ReviewContentPatch, at: Date): Result<Change, DomainError> {
    const allowed = this.canEdit(at);
    if (!allowed.ok) return allowed;
    const next = applyContentPatch(this.content, patch);
    if (!next.ok) return next;
    if (sameContent(this.content, next.value)) return ok({ changed: false });
    this.state = {
      ...this.state,
      ...next.value,
      editHistory: [...this.state.editHistory, { ...this.content, replacedAt: at }],
      editedAt: at,
      version: this.state.version + 1,
      updatedAt: at,
    };
    return ok({ changed: true });
  }

  /** The author deletes the review (it leaves listings and the rating, the slot frees up). */
  removeByAuthor(by: UserId, at: Date): Result<Change, DomainError> {
    if (!this.isAuthor(by)) {
      return err(CommonErrors.Forbidden({ reason: 'only the author can delete a review' }));
    }
    if (this.state.status === 'removed') return ok({ changed: false });
    const next = reviewStatusMachine.transition(this.state.status, 'remove');
    if (!next.ok) return next;
    this.state = {
      ...this.state,
      status: next.value,
      removedReason: 'author',
      removedAt: at,
      version: this.state.version + 1,
      updatedAt: at,
    };
    return ok({ changed: true });
  }

  /**
   * Applies a platform moderation decision (`ReviewModerated`). Idempotent: redelivery, or an action
   * the review already satisfies, changes nothing; a removed review stays removed.
   */
  moderate(
    action: ModerationAction,
    reason: string | null,
    by: string,
    at: Date,
  ): Result<Change, DomainError> {
    const event = moderationEvent(this.state.status, action);
    if (event === null) return ok({ changed: false });
    const next = reviewStatusMachine.transition(this.state.status, event);
    if (!next.ok) return next;
    const removed = next.value === 'removed';
    this.state = {
      ...this.state,
      status: next.value,
      removedReason: removed ? 'moderation' : null,
      removedAt: removed ? at : null,
      moderationReason: reason,
      moderatedBy: by,
      moderatedAt: at,
      version: this.state.version + 1,
      updatedAt: at,
    };
    return ok({ changed: true });
  }

  /** Businesses reply to published or hidden reviews, never to removed ones. */
  acceptsReply(): Result<void, DomainError> {
    return this.state.status === 'removed'
      ? err(ReviewErrors.ReviewRemoved({ reviewId: this.state.id }))
      : ok();
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  private postedEvent(): PendingEvent<'ReviewPosted'> {
    const s = this.state;
    return pendingEvent('ReviewPosted', {
      organizationId: s.organizationId,
      reviewId: s.id,
      userId: s.userId,
      customerId: s.customerId,
      subjectType: s.subjectType,
      subjectId: s.subjectId,
      rating: s.rating,
      verifiedPurchase: s.verifiedPurchase,
      invoiceId: s.invoiceId,
      postedAt: s.postedAt.toISOString(),
    });
  }
}

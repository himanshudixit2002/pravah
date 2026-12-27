import { type ReplyProps } from './reply';
import { type ReviewProps } from './review';
import { type Rating, type ReviewStatus, type SubjectType } from './types';

/** The public part of a business reply. */
export interface ReplyView {
  readonly body: string;
  readonly repliedAt: Date;
  readonly editedAt: Date | null;
}

/**
 * A review as anyone may see it: no account, customer or invoice ids, the author's name masked
 * ("Priya M.", `null` for unknown or deleted accounts). `viewer*` flags describe the caller (false
 * for anonymous callers) so the UI can offer "vote" or "edit" without exposing who wrote what.
 */
export interface PublicReviewView {
  readonly id: string;
  readonly organizationId: string;
  readonly subjectType: SubjectType;
  readonly subjectId: string;
  readonly rating: Rating;
  readonly title: string | null;
  readonly body: string | null;
  readonly photoFileIds: readonly string[];
  readonly verifiedPurchase: boolean;
  readonly status: ReviewStatus;
  readonly authorName: string | null;
  readonly postedAt: Date;
  readonly editedAt: Date | null;
  readonly helpfulCount: number;
  readonly reply: ReplyView | null;
  readonly viewerIsAuthor: boolean;
  readonly viewerHasVoted: boolean;
}

/** A full review row with its reply, for its author and for the reviewed business. */
export interface ReviewRecord {
  readonly review: ReviewProps;
  readonly reply: ReplyProps | null;
  readonly authorName: string | null;
}

/** One user's "this review was helpful" mark; at most one per review and user. */
export interface HelpfulVote {
  readonly reviewId: string;
  readonly userId: string;
  readonly votedAt: Date;
}

export interface VoteOutcome {
  readonly reviewId: string;
  readonly helpfulCount: number;
  /** Whether the caller's vote stands after the call. */
  readonly voted: boolean;
}

export function toReplyView(reply: ReplyProps | null): ReplyView | null {
  return reply === null
    ? null
    : { body: reply.body, repliedAt: reply.repliedAt, editedAt: reply.editedAt };
}

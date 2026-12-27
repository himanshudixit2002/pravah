import {
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { REPLY_MAX_LENGTH, type ReviewId } from './types';
import { requiredText } from './validation';

export interface ReplyProps {
  readonly reviewId: ReviewId;
  readonly organizationId: OrganizationId;
  readonly body: string;
  readonly repliedBy: UserId;
  readonly repliedAt: Date;
  readonly editedBy: UserId | null;
  readonly editedAt: Date | null;
  readonly version: number;
}

export interface NewReply {
  readonly reviewId: ReviewId;
  readonly organizationId: OrganizationId;
  readonly body: string;
  readonly by: UserId;
  readonly at: Date;
}

/** The business's single public answer to a review; editable, never more than one. */
export class Reply {
  private constructor(private state: ReplyProps) {}

  static create(input: NewReply): Result<Reply, DomainError> {
    const body = requiredText('body', input.body, REPLY_MAX_LENGTH);
    if (!body.ok) return body;
    return ok(
      new Reply({
        reviewId: input.reviewId,
        organizationId: input.organizationId,
        body: body.value,
        repliedBy: input.by,
        repliedAt: input.at,
        editedBy: null,
        editedAt: null,
        version: 1,
      }),
    );
  }

  static rehydrate(props: ReplyProps): Reply {
    return new Reply(props);
  }

  get props(): ReplyProps {
    return this.state;
  }

  /** Replaces the body; the same text again is a no-op (`false`). */
  edit(body: string, by: UserId, at: Date): Result<boolean, DomainError> {
    const next = requiredText('body', body, REPLY_MAX_LENGTH);
    if (!next.ok) return next;
    if (next.value === this.state.body) return ok(false);
    this.state = {
      ...this.state,
      body: next.value,
      editedBy: by,
      editedAt: at,
      version: this.state.version + 1,
    };
    return ok(true);
  }
}

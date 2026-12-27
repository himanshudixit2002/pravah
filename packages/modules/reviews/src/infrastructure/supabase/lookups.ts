import { asId, ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type ReviewPhotoVerifier, type ReviewSubjectDirectory } from '../../domain/ports';
import { type ReviewSubject } from '../../domain/review-subject';
import { type SubjectRef } from '../../domain/types';
import { FUNCTIONS, type SupabaseLike } from './client';
import { one, required } from './errors';
import { SubjectContextRowSchema, UuidListSchema } from './rows';

/** `reviews_subject_context`: whether the subject is reviewable and the session user a member there. */
export class SupabaseReviewSubjectDirectory implements ReviewSubjectDirectory {
  constructor(private readonly client: SupabaseLike) {}

  async resolve(subject: SubjectRef, _reviewerId: UserId): AsyncResult<ReviewSubject | null> {
    const row = await one(
      this.client.rpc(FUNCTIONS.subjectContext, {
        p_subject_type: subject.subjectType,
        p_subject_id: subject.subjectId.toLowerCase(),
      }),
      SubjectContextRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null) return ok(null);
    return ok({
      subjectType: row.value.subject_type,
      subjectId: row.value.subject_id,
      organizationId: asId<'OrganizationId'>(row.value.organization_id),
      reviewerIsMember: row.value.reviewer_is_member,
    });
  }
}

/** `reviews_unusable_photos`: which ids are not the session user's finished public uploads. */
export class SupabaseReviewPhotoVerifier implements ReviewPhotoVerifier {
  constructor(private readonly client: SupabaseLike) {}

  async unusable(_ownerId: UserId, fileIds: readonly string[]): AsyncResult<string[]> {
    if (fileIds.length === 0) return ok([]);
    return required(
      this.client.rpc(FUNCTIONS.unusablePhotos, {
        p_file_ids: fileIds.map((id) => id.toLowerCase()),
      }),
      UuidListSchema,
      FUNCTIONS.unusablePhotos,
    );
  }
}

import { err, ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { ReviewErrors } from '../domain/errors';
import { type ReviewPhotoVerifier } from '../domain/ports';

/** Every photo must be a finished public image the reviewer uploaded; reports the ones that are not. */
export async function checkPhotos(
  verifier: ReviewPhotoVerifier,
  ownerId: UserId,
  fileIds: readonly string[],
): AsyncResult<void> {
  if (fileIds.length === 0) return ok();
  const unusable = await verifier.unusable(ownerId, fileIds);
  if (!unusable.ok) return unusable;
  return unusable.value.length === 0
    ? ok()
    : err(ReviewErrors.PhotosNotUsable({ fileIds: unusable.value }));
}

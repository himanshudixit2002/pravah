import {
  asId,
  CommonErrors,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type Result,
} from '@pravah/kernel';
import { loadFile, requireReadAccess } from './access';
import { type FilesDeps } from './deps';
import { type GetFileUrlInput } from '../contracts/commands';
import { type FileUrlDto } from '../contracts/file-dto';
import { FileErrors } from '../domain/errors';
import { normalizeImageTransform, type ImageTransform } from '../domain/image-transform';
import { type ObjectRef } from '../domain/types';
import { kindOf } from '../domain/upload-policy';

/**
 * Public files get a permanent public URL; private files get a signed URL that expires. Image transforms
 * (width, height, quality, resize) apply to both; storage drops EXIF from every transformed image.
 *
 * A public, ready file is served to anyone, signed in or not, from `findPublicRef`, which exposes only
 * where the bytes are. Everything else needs a caller who may read the row, and access is checked
 * before the state: a stranger learns nothing about whether a file exists, is uploading or was deleted.
 */
export class GetFileUrlUseCase {
  constructor(private readonly deps: FilesDeps) {}

  async execute(input: GetFileUrlInput, ctx: ActorContext): AsyncResult<FileUrlDto> {
    const fileId = asId<'FileId'>(input.fileId);
    const transform = normalizeImageTransform(input.transform);
    if (!transform.ok) return transform;

    const published = await this.deps.repository.findPublicRef(fileId);
    if (!published.ok) return published;
    if (published.value !== null) {
      return this.publicUrl(
        fileId,
        published.value.ref,
        published.value.contentType,
        transform.value,
      );
    }

    // Anonymous callers can only ever have public files; there is no row they may read.
    if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
    const loaded = await loadFile(this.deps.repository, fileId);
    if (!loaded.ok) return loaded;
    const file = loaded.value;
    const access = requireReadAccess(ctx, file);
    if (!access.ok) return access;
    if (file.status === 'deleted') return err(FileErrors.NotFound({ fileId }));
    if (!file.isReady) return err(FileErrors.NotReady({ fileId }));
    if (file.visibility === 'public') {
      // Finalized between the two reads: a public file all the same.
      return this.publicUrl(fileId, file.ref, file.snapshot().contentType, transform.value);
    }
    if (transform.value !== undefined && !file.isImage) {
      return err(FileErrors.InvalidTransform({ reason: 'not an image', fileId }));
    }

    const ttl = Math.min(
      input.expiresInSeconds ?? this.deps.config.defaultSignedUrlTtlSeconds,
      this.deps.config.maxSignedUrlTtlSeconds,
    );
    const signed = await this.deps.storage.getSignedUrl(file.ref, ttl, transform.value);
    if (!signed.ok) return signed;
    return ok({
      fileId,
      url: signed.value.url,
      visibility: 'private',
      expiresAt: signed.value.expiresAt.toISOString(),
    });
  }

  /** Public bytes need no signature; the URL is derived from the bucket and path alone. */
  private publicUrl(
    fileId: string,
    ref: ObjectRef,
    contentType: string,
    transform: ImageTransform | undefined,
  ): Result<FileUrlDto> {
    if (transform !== undefined && kindOf(contentType) !== 'image') {
      return err(FileErrors.InvalidTransform({ reason: 'not an image', fileId }));
    }
    return ok({
      fileId,
      url: this.deps.storage.getPublicUrl(ref, transform),
      visibility: 'public',
      expiresAt: null,
    });
  }
}

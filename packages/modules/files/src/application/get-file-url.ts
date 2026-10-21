import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadFile, requireReadAccess } from './access';
import { type FilesDeps } from './deps';
import { type GetFileUrlInput } from '../contracts/commands';
import { type FileUrlDto } from '../contracts/file-dto';
import { FileErrors } from '../domain/errors';
import { normalizeImageTransform } from '../domain/image-transform';

/**
 * Public files get a permanent public URL; private files get a signed URL that expires. Image transforms
 * (width, height, quality, resize) apply to both; storage drops EXIF from every transformed image.
 */
export class GetFileUrlUseCase {
  constructor(private readonly deps: FilesDeps) {}

  async execute(input: GetFileUrlInput, ctx: ActorContext): AsyncResult<FileUrlDto> {
    const loaded = await loadFile(this.deps.repository, asId(input.fileId));
    if (!loaded.ok) return loaded;
    const file = loaded.value;
    if (file.status === 'deleted') return err(FileErrors.NotFound({ fileId: file.id }));
    if (!file.isReady) return err(FileErrors.NotReady({ fileId: file.id }));
    const access = requireReadAccess(ctx, file);
    if (!access.ok) return access;

    const transform = normalizeImageTransform(input.transform);
    if (!transform.ok) return transform;
    if (transform.value !== undefined && !file.isImage) {
      return err(FileErrors.InvalidTransform({ reason: 'not an image', fileId: file.id }));
    }

    if (file.visibility === 'public') {
      return ok({
        fileId: file.id,
        url: this.deps.storage.getPublicUrl(file.ref, transform.value),
        visibility: 'public',
        expiresAt: null,
      });
    }
    const ttl = Math.min(
      input.expiresInSeconds ?? this.deps.config.defaultSignedUrlTtlSeconds,
      this.deps.config.maxSignedUrlTtlSeconds,
    );
    const signed = await this.deps.storage.getSignedUrl(file.ref, ttl, transform.value);
    if (!signed.ok) return signed;
    return ok({
      fileId: file.id,
      url: signed.value.url,
      visibility: 'private',
      expiresAt: signed.value.expiresAt.toISOString(),
    });
  }
}

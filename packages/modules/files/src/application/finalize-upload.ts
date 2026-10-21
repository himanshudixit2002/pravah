import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadFile, requireWriteAccess } from './access';
import { type FilesDeps } from './deps';
import { toFileDto } from './dto';
import { type FinalizeUploadInput } from '../contracts/commands';
import { type FileDto } from '../contracts/file-dto';
import { FileErrors } from '../domain/errors';
import { maxBytesFor, normalizeContentType } from '../domain/upload-policy';

/**
 * Confirms the bytes landed, re-validates size and type against what storage actually holds, flips the
 * row to `ready` and emits `FileUploaded`. Calling it again on a ready file returns the file unchanged.
 */
export class FinalizeUploadUseCase {
  constructor(private readonly deps: FilesDeps) {}

  async execute(input: FinalizeUploadInput, ctx: ActorContext): AsyncResult<FileDto> {
    const loaded = await loadFile(this.deps.repository, asId(input.fileId));
    if (!loaded.ok) return loaded;
    const file = loaded.value;
    const access = requireWriteAccess(ctx, file);
    if (!access.ok) return access;
    if (file.isReady) return ok(toFileDto(file));

    const info = await this.deps.storage.finalizeUpload(file.ref);
    if (!info.ok) return info;
    const snapshot = file.snapshot();
    const sizeBytes = info.value.sizeBytes ?? input.sizeBytes ?? snapshot.sizeBytes;
    const maxBytes = maxBytesFor(snapshot.contentType);
    if (maxBytes !== null && sizeBytes > maxBytes) {
      // The row stays pending; the purge job removes stale intents and their bytes.
      return err(FileErrors.TooLarge({ sizeBytes, maxBytes, fileId: file.id }));
    }
    if (
      info.value.contentType !== null &&
      normalizeContentType(info.value.contentType) !== snapshot.contentType
    ) {
      return err(
        FileErrors.ContentTypeMismatch({
          declared: snapshot.contentType,
          actual: info.value.contentType,
        }),
      );
    }

    const finalized = file.finalize(
      {
        sizeBytes,
        width: input.width,
        height: input.height,
        checksum: input.checksum ?? info.value.checksum,
      },
      {
        eventId: this.deps.ids.next(),
        occurredAt: ctx.clock.now(),
        actorId: ctx.actorId,
        correlationId: ctx.correlationId,
      },
    );
    if (!finalized.ok) return finalized;
    const saved = await this.deps.repository.finalize(file);
    if (!saved.ok) return saved;
    ctx.logger.info('files.upload_finalized', { fileId: file.id, sizeBytes });
    return ok(toFileDto(saved.value));
  }
}

import {
  asId,
  CommonErrors,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type Result,
} from '@pravah/kernel';
import { loadFile, requireWriteAccess } from './access';
import { type FilesDeps } from './deps';
import { toFileDto } from './dto';
import { type FinalizeUploadInput } from '../contracts/commands';
import { type FileDto } from '../contracts/file-dto';
import { FileErrors } from '../domain/errors';
import { type StoredFile } from '../domain/file';
import { checkQuota } from '../domain/quota';
import { canTransition } from '../domain/state-machine';
import { maxBytesFor, normalizeContentType } from '../domain/upload-policy';

/**
 * Confirms the bytes landed, re-validates size, type and organization quota against what storage
 * actually holds, flips the row to `ready` and emits `FileUploaded`. Calling it again on a ready file
 * returns the file unchanged. Whatever fails leaves the intent `pending`; the purge job's stale-intent
 * sweep removes it and any bytes after `pendingIntentTtlSeconds`.
 */
export class FinalizeUploadUseCase {
  constructor(private readonly deps: FilesDeps) {}

  async execute(input: FinalizeUploadInput, ctx: ActorContext): AsyncResult<FileDto> {
    const loaded = await loadFile(this.deps.repository, asId(input.fileId), ctx);
    if (!loaded.ok) return loaded;
    const file = loaded.value;
    const access = requireWriteAccess(ctx, file);
    if (!access.ok) return access;
    if (file.isReady) return ok(toFileDto(file));
    // A deleted intent never reaches storage.
    if (!canTransition(file.status, 'finalize')) {
      return err(CommonErrors.InvalidStateTransition({ from: file.status, event: 'finalize' }));
    }

    const info = await this.deps.storage.finalizeUpload(file.ref);
    if (!info.ok) return info;
    const snapshot = file.snapshot();
    const sizeBytes = info.value.sizeBytes ?? input.sizeBytes ?? snapshot.sizeBytes;
    const checked = this.checkObject(file, sizeBytes, info.value.contentType);
    if (!checked.ok) return checked;
    const quota = await this.recheckQuota(file, sizeBytes);
    if (!quota.ok) return quota;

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

  /** The object storage holds must be non-empty, within the cap and of the declared type. */
  private checkObject(
    file: StoredFile,
    sizeBytes: number,
    storedContentType: string | null,
  ): Result<void> {
    const contentType = file.snapshot().contentType;
    if (!Number.isInteger(sizeBytes) || sizeBytes <= 0) {
      return err(
        CommonErrors.ValidationFailed({ field: 'sizeBytes', value: sizeBytes, fileId: file.id }),
      );
    }
    const maxBytes = maxBytesFor(contentType);
    if (maxBytes !== null && sizeBytes > maxBytes) {
      return err(FileErrors.TooLarge({ sizeBytes, maxBytes, fileId: file.id }));
    }
    if (storedContentType !== null && normalizeContentType(storedContentType) !== contentType) {
      return err(
        FileErrors.ContentTypeMismatch({ declared: contentType, actual: storedContentType }),
      );
    }
    return ok();
  }

  /**
   * `RequestUpload` reserved the client-declared size, but a signed upload URL cannot cap the PUT, so the
   * bytes may be far larger than declared. The real size replaces the reservation and must still fit.
   * User-owned files do not count towards any organization quota.
   */
  private async recheckQuota(file: StoredFile, actualBytes: number): Promise<Result<void>> {
    const s = file.snapshot();
    if (s.ownerUserId !== null || s.organizationId === null) return ok();
    const used = await this.deps.repository.quotaUsed(s.organizationId);
    if (!used.ok) return used;
    const limitBytes = await this.deps.quota.limitBytes(s.organizationId);
    const checked = checkQuota({
      usedBytes: Math.max(0, used.value - s.sizeBytes),
      limitBytes,
      incomingBytes: actualBytes,
    });
    return checked.ok ? ok() : err(checked.error);
  }
}

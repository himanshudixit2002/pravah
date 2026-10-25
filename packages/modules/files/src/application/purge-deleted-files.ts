import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireServiceRole } from './access';
import { type FilesDeps } from './deps';
import { type PurgeDeletedFilesInput, type PurgeDeletedFilesOutput } from '../contracts/commands';
import { type StoredFile } from '../domain/file';
import { type FileId } from '../domain/types';

/** Rows per pass when the caller does not choose. */
export const DEFAULT_PURGE_BATCH = 100;

interface SweepResult {
  readonly removed: number;
  readonly failed: readonly FileId[];
}

/**
 * Worker-side, two passes: (1) files deleted longer ago than the grace period lose their bytes, then
 * their rows; (2) upload intents still `pending` past `pendingIntentTtlSeconds` are abandoned, so their
 * quota reservation and any bytes a client PUT without ever finalizing are released the same way.
 * Service role only: no RLS policy lets anyone else hard-delete rows, so an RLS-scoped run would remove
 * bytes and leave their rows behind. TODO(later-files-cleanup-job): schedule this from pg_cron through
 * an Edge Function.
 */
export class PurgeDeletedFilesUseCase {
  constructor(private readonly deps: FilesDeps) {}

  async execute(
    input: PurgeDeletedFilesInput,
    ctx: ActorContext,
  ): AsyncResult<PurgeDeletedFilesOutput> {
    const allowed = requireServiceRole(ctx);
    if (!allowed.ok) return allowed;
    const limit = input.limit ?? DEFAULT_PURGE_BATCH;
    const now = ctx.clock.now().getTime();
    const graceSeconds = input.graceSeconds ?? this.deps.config.purgeGraceSeconds;

    const deleted = await this.deps.repository.listDeletedBefore(
      new Date(now - graceSeconds * 1000),
      limit,
    );
    if (!deleted.ok) return deleted;
    const purged = await this.sweep(deleted.value, ctx);
    if (!purged.ok) return purged;

    const stale = await this.deps.repository.listPendingBefore(
      new Date(now - this.deps.config.pendingIntentTtlSeconds * 1000),
      limit,
    );
    if (!stale.ok) return stale;
    const expired = await this.sweep(stale.value, ctx);
    if (!expired.ok) return expired;

    const failed = [...purged.value.failed, ...expired.value.failed];
    ctx.logger.info('files.purged', {
      purged: purged.value.removed,
      expiredIntents: expired.value.removed,
      failed: failed.length,
    });
    return ok({ purged: purged.value.removed, expiredIntents: expired.value.removed, failed });
  }

  /** Bytes first, rows second: a row only goes once storage no longer holds anything for it. */
  private async sweep(files: readonly StoredFile[], ctx: ActorContext): AsyncResult<SweepResult> {
    const removable: FileId[] = [];
    const failed: FileId[] = [];
    for (const file of files) {
      const deleted = await this.deps.storage.delete(file.ref);
      if (deleted.ok) removable.push(file.id);
      else {
        failed.push(file.id);
        ctx.logger.warn('files.purge_failed', { fileId: file.id, code: deleted.error.code });
      }
    }
    const removed = removable.length === 0 ? ok(0) : await this.deps.repository.remove(removable);
    if (!removed.ok) return removed;
    if (removed.value < removable.length) {
      // Bytes are gone but fewer rows went: a concurrent run took them, or the repository's client is
      // not the service role. Either way it must not pass silently.
      ctx.logger.warn('files.purge_rows_kept', {
        expected: removable.length,
        removed: removed.value,
      });
    }
    return ok({ removed: removed.value, failed });
  }
}

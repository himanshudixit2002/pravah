import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireServiceOrAdmin } from './access';
import { type FilesDeps } from './deps';
import { type PurgeDeletedFilesInput, type PurgeDeletedFilesOutput } from '../contracts/commands';
import { type FileId } from '../domain/types';

export const DEFAULT_PURGE_BATCH = 100;

/**
 * Worker-side: removes the bytes of files deleted longer ago than the grace period, then the rows.
 * TODO(later-files-cleanup-job): schedule this from pg_cron through an Edge Function; it also needs a
 * second pass for stale `pending` intents whose bytes never arrived or failed validation.
 */
export class PurgeDeletedFilesUseCase {
  constructor(private readonly deps: FilesDeps) {}

  async execute(
    input: PurgeDeletedFilesInput,
    ctx: ActorContext,
  ): AsyncResult<PurgeDeletedFilesOutput> {
    const allowed = requireServiceOrAdmin(ctx);
    if (!allowed.ok) return allowed;
    const graceSeconds = input.graceSeconds ?? this.deps.config.purgeGraceSeconds;
    const cutoff = new Date(ctx.clock.now().getTime() - graceSeconds * 1000);
    const candidates = await this.deps.repository.listDeletedBefore(
      cutoff,
      input.limit ?? DEFAULT_PURGE_BATCH,
    );
    if (!candidates.ok) return candidates;

    const removable: FileId[] = [];
    const failed: string[] = [];
    for (const file of candidates.value) {
      const deleted = await this.deps.storage.delete(file.ref);
      if (deleted.ok) removable.push(file.id);
      else {
        failed.push(file.id);
        ctx.logger.warn('files.purge_failed', { fileId: file.id, code: deleted.error.code });
      }
    }
    const removed = removable.length === 0 ? ok(0) : await this.deps.repository.remove(removable);
    if (!removed.ok) return removed;
    ctx.logger.info('files.purged', { purged: removed.value, failed: failed.length });
    return ok({ purged: removed.value, failed });
  }
}

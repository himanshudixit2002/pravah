import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadFile, requireWriteAccess } from './access';
import { type FilesDeps } from './deps';
import { type DeleteFileInput } from '../contracts/commands';

/** Soft delete. The bytes stay until `PurgeDeletedFiles` runs after the grace period. */
export class DeleteFileUseCase {
  constructor(private readonly deps: FilesDeps) {}

  async execute(input: DeleteFileInput, ctx: ActorContext): AsyncResult<void> {
    const loaded = await loadFile(this.deps.repository, asId(input.fileId), ctx);
    if (!loaded.ok) return loaded;
    const file = loaded.value;
    const access = requireWriteAccess(ctx, file);
    if (!access.ok) return access;
    const deleted = file.markDeleted(ctx.clock.now(), ctx.actorId);
    if (!deleted.ok) return deleted;
    const saved = await this.deps.repository.save(file);
    if (!saved.ok) return saved;
    ctx.logger.info('files.deleted', { fileId: file.id });
    return ok();
  }
}

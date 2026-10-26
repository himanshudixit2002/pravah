import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadFile, requireWriteAccess } from './access';
import { type FilesDeps } from './deps';
import { toFileDto } from './dto';
import { type AttachFileInput } from '../contracts/commands';
import { type FileDto } from '../contracts/file-dto';

/** Re-points a file at the entity that uses it, for example `('product', productId)` after a product is saved. */
export class AttachFileUseCase {
  constructor(private readonly deps: FilesDeps) {}

  async execute(input: AttachFileInput, ctx: ActorContext): AsyncResult<FileDto> {
    const loaded = await loadFile(this.deps.repository, asId(input.fileId), ctx);
    if (!loaded.ok) return loaded;
    const file = loaded.value;
    const access = requireWriteAccess(ctx, file);
    if (!access.ok) return access;
    const attached = file.attachTo(input.owner, ctx.clock.now(), ctx.actorId);
    if (!attached.ok) return attached;
    const saved = await this.deps.repository.save(file);
    if (!saved.ok) return saved;
    return ok(toFileDto(saved.value));
  }
}

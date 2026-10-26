import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadFile, requireReadAccess } from '../access';
import { type FilesDeps } from '../deps';
import { toFileDto } from '../dto';
import { type GetFileInput } from '../../contracts/commands';
import { type FileDto } from '../../contracts/file-dto';

/** One file row, for anyone allowed to read it. */
export class GetFileQuery {
  constructor(private readonly deps: FilesDeps) {}

  async execute(input: GetFileInput, ctx: ActorContext): AsyncResult<FileDto> {
    const loaded = await loadFile(this.deps.repository, asId(input.fileId), ctx);
    if (!loaded.ok) return loaded;
    const access = requireReadAccess(ctx, loaded.value);
    if (!access.ok) return access;
    return ok(toFileDto(loaded.value));
  }
}

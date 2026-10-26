import { type FileRepository, type FileStorage } from '@pravah/files';
import { asId, ok, type AsyncResult } from '@pravah/kernel';
import { type PublicFileUrls } from '../../domain/ports';

/**
 * Public URLs through the files module: `findPublicRef` only answers for ready, public files
 * (`files_public_ref` in SQL, callable by anon), so private documents never get a URL here.
 */
export class FilesPublicUrls implements PublicFileUrls {
  constructor(
    private readonly files: Pick<FileRepository, 'findPublicRef'>,
    private readonly storage: Pick<FileStorage, 'getPublicUrl'>,
  ) {}

  async resolve(fileIds: readonly string[]): AsyncResult<ReadonlyMap<string, string>> {
    const out = new Map<string, string>();
    for (const id of new Set(fileIds)) {
      const ref = await this.files.findPublicRef(asId<'FileId'>(id));
      if (!ref.ok) return ref;
      if (ref.value !== null) out.set(id, this.storage.getPublicUrl(ref.value.ref));
    }
    return ok(out);
  }
}

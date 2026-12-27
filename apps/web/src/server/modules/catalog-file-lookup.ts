import { type FileLookup } from '@pravah/catalog';
import { type FileRepository } from '@pravah/files';
import { all, asId, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';

/**
 * catalog's `FileLookup` port over the files module: a media id may be attached to a product only
 * when the file exists, belongs to the same organization and finished uploading. The repository
 * reads through the member's RLS client, so files of other tenants are invisible anyway.
 */
export class FilesBackedFileLookup implements FileLookup {
  constructor(private readonly files: Pick<FileRepository, 'findById'>) {}

  async existing(
    organizationId: OrganizationId,
    fileIds: readonly string[],
  ): AsyncResult<ReadonlySet<string>> {
    const unique = [...new Set(fileIds)];
    const lookups = await Promise.all(unique.map((id) => this.files.findById(asId<'FileId'>(id))));
    const found = all(lookups);
    if (!found.ok) return found;
    const attachable = new Set<string>();
    unique.forEach((id, index) => {
      const file = found.value[index];
      if (file && file.organizationId === organizationId && file.isReady) attachable.add(id);
    });
    return ok(attachable);
  }
}

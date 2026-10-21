import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type FileLookup } from '../domain/ports';
import { type FileId } from '../domain/types';

/**
 * `FileLookup` that trusts every id. The composition root swaps in the files module's adapter
 * once both are wired; until then media ids are accepted as the brief allows.
 */
export class AcceptAllFileLookup implements FileLookup {
  existing(
    _organizationId: OrganizationId,
    fileIds: readonly FileId[],
  ): AsyncResult<ReadonlySet<string>> {
    return Promise.resolve(ok(new Set<string>(fileIds)));
  }
}

/** Test double: only registered ids exist, per organization. */
export class InMemoryFileLookup implements FileLookup {
  private readonly known = new Map<string, Set<string>>();

  register(organizationId: OrganizationId, ...fileIds: readonly string[]): void {
    const bucket = this.known.get(organizationId) ?? new Set<string>();
    for (const id of fileIds) bucket.add(id);
    this.known.set(organizationId, bucket);
  }

  existing(
    organizationId: OrganizationId,
    fileIds: readonly FileId[],
  ): AsyncResult<ReadonlySet<string>> {
    const bucket = this.known.get(organizationId) ?? new Set<string>();
    return Promise.resolve(ok(new Set<string>(fileIds.filter((id) => bucket.has(id)))));
  }
}

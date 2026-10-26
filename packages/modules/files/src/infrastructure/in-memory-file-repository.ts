import { type EventPublisher } from '@pravah/events';
import {
  CommonErrors,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { decodeFileCursor, encodeFileCursor, type FileCursor } from './file-cursor';
import { StoredFile, type StoredFileProps } from '../domain/file';
import { type FileRepository, type OwnerFilesQuery, type PublicFileRef } from '../domain/ports';
import { type FileId } from '../domain/types';

const noopPublisher: EventPublisher = { publish: () => Promise.resolve() };

function newestFirst(a: StoredFileProps, b: StoredFileProps): number {
  const byTime = b.createdAt.getTime() - a.createdAt.getTime();
  return byTime !== 0 ? byTime : b.id < a.id ? -1 : b.id > a.id ? 1 : 0;
}

/** In memory every timestamp is a `Date` (milliseconds), so comparing instants is exact here. */
function isAfterCursor(row: StoredFileProps, cursor: FileCursor): boolean {
  const createdAt = row.createdAt.getTime();
  const at = Date.parse(cursor.createdAt);
  return createdAt < at || (createdAt === at && row.id < cursor.id);
}

function oldestFirst(rows: { row: StoredFileProps; at: number }[], limit: number): StoredFile[] {
  return rows
    .sort((a, b) => a.at - b.at)
    .slice(0, limit)
    .map(({ row }) => StoredFile.rehydrate(row));
}

/** Map-backed repository with the same semantics as the SQL: unique path, version bumps, quota sum. */
export class InMemoryFileRepository implements FileRepository {
  private readonly rows = new Map<string, StoredFileProps>();

  constructor(private readonly publisher: EventPublisher = noopPublisher) {}

  insert(file: StoredFile): AsyncResult<void> {
    const props = file.snapshot();
    if (this.rows.has(props.id))
      return Promise.resolve(err(CommonErrors.Conflict({ id: props.id })));
    for (const existing of this.rows.values()) {
      if (existing.path === props.path) {
        return Promise.resolve(err(CommonErrors.Conflict({ path: props.path })));
      }
    }
    this.rows.set(props.id, props);
    return Promise.resolve(ok());
  }

  findById(id: FileId): AsyncResult<StoredFile | null> {
    const props = this.rows.get(id);
    return Promise.resolve(ok(props === undefined ? null : StoredFile.rehydrate(props)));
  }

  findPublicRef(id: FileId): AsyncResult<PublicFileRef | null> {
    const row = this.rows.get(id);
    const isPublic =
      row?.visibility === 'public' && row.status === 'ready' && row.deletedAt === null;
    return Promise.resolve(
      ok(
        isPublic
          ? {
              id: row.id,
              ref: { bucket: row.bucket, path: row.path },
              contentType: row.contentType,
              width: row.width,
              height: row.height,
            }
          : null,
      ),
    );
  }

  async finalize(file: StoredFile): AsyncResult<StoredFile> {
    const props = file.snapshot();
    const existing = this.rows.get(props.id);
    if (existing === undefined) return err(CommonErrors.NotFound({ id: props.id }));
    if (existing.status !== 'pending') {
      return err(CommonErrors.InvalidStateTransition({ from: existing.status, event: 'finalize' }));
    }
    const stored: StoredFileProps = { ...props, version: existing.version + 1 };
    this.rows.set(props.id, stored);
    // The SQL function appends the event in the same transaction; here the publisher stands in for it.
    await this.publisher.publish(file.pullEvents());
    return ok(StoredFile.rehydrate(stored));
  }

  save(file: StoredFile): AsyncResult<StoredFile> {
    const props = file.snapshot();
    const existing = this.rows.get(props.id);
    if (existing === undefined)
      return Promise.resolve(err(CommonErrors.NotFound({ id: props.id })));
    if (existing.version !== props.version) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            id: props.id,
            expected: props.version,
            actual: existing.version,
          }),
        ),
      );
    }
    // As the write trigger rules for client writes: save attaches and soft-deletes; only `finalize`
    // confirms an upload, and a deleted file stays deleted.
    if (
      existing.status !== props.status &&
      (props.status !== 'deleted' || existing.status === 'deleted')
    ) {
      return Promise.resolve(
        err(CommonErrors.InvalidStateTransition({ from: existing.status, to: props.status })),
      );
    }
    const stored: StoredFileProps = { ...props, version: existing.version + 1 };
    this.rows.set(props.id, stored);
    return Promise.resolve(ok(StoredFile.rehydrate(stored)));
  }

  listForOwner(query: OwnerFilesQuery): AsyncResult<Page<StoredFile>> {
    const cursor = query.page.cursor === undefined ? null : decodeFileCursor(query.page.cursor);
    if (query.page.cursor !== undefined && cursor === null) {
      return Promise.resolve(err(CommonErrors.ValidationFailed({ field: 'cursor' })));
    }
    const matching = [...this.rows.values()]
      .filter(
        (row) =>
          row.organizationId === query.organizationId &&
          row.ownerType === query.ownerType &&
          row.ownerId === query.ownerId &&
          (query.purpose === undefined || row.purpose === query.purpose) &&
          (query.includeDeleted === true || row.status !== 'deleted') &&
          (cursor === null || isAfterCursor(row, cursor)),
      )
      .sort(newestFirst)
      .slice(0, query.page.limit + 1)
      .map((row) => StoredFile.rehydrate(row));
    return Promise.resolve(
      ok(
        pageFromRows(matching, query.page.limit, (file) => {
          const s = file.snapshot();
          return encodeFileCursor({ createdAt: s.createdAt.toISOString(), id: s.id });
        }),
      ),
    );
  }

  quotaUsed(organizationId: OrganizationId): AsyncResult<number> {
    let total = 0;
    for (const row of this.rows.values()) {
      if (
        row.organizationId === organizationId &&
        row.ownerUserId === null &&
        row.deletedAt === null &&
        (row.status === 'pending' || row.status === 'ready')
      ) {
        total += row.sizeBytes;
      }
    }
    return Promise.resolve(ok(total));
  }

  listDeletedBefore(cutoff: Date, limit: number): AsyncResult<readonly StoredFile[]> {
    const rows = [...this.rows.values()].flatMap((row) =>
      row.status === 'deleted' &&
      row.deletedAt !== null &&
      row.deletedAt.getTime() <= cutoff.getTime()
        ? [{ row, at: row.deletedAt.getTime() }]
        : [],
    );
    return Promise.resolve(ok(oldestFirst(rows, limit)));
  }

  listPendingBefore(cutoff: Date, limit: number): AsyncResult<readonly StoredFile[]> {
    const rows = [...this.rows.values()].flatMap((row) =>
      row.status === 'pending' && row.createdAt.getTime() <= cutoff.getTime()
        ? [{ row, at: row.createdAt.getTime() }]
        : [],
    );
    return Promise.resolve(ok(oldestFirst(rows, limit)));
  }

  remove(ids: readonly FileId[]): AsyncResult<number> {
    let removed = 0;
    for (const id of ids) if (this.rows.delete(id)) removed += 1;
    return Promise.resolve(ok(removed));
  }

  /** Test helper: every stored row. */
  all(): StoredFileProps[] {
    return [...this.rows.values()];
  }

  /** Test helper: seeds a row as persisted state. */
  seed(props: StoredFileProps): void {
    this.rows.set(props.id, props);
  }
}

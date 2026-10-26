import {
  CommonErrors,
  err,
  ok,
  pageFromRows,
  pageOf,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { z } from 'zod';
import { decodeFileCursor, encodeFileCursor } from './file-cursor';
import {
  fileToInsertRow,
  fileToUpdateRow,
  parseFileRow,
  parseFileRows,
  parsePublicFileRef,
  parseRawFileRows,
  rowToFile,
} from './rows';
import { asDbClientLike, type FilesDbClient, type FilesDbClientLike } from './supabase-client';
import { mapSupabaseError, type PostgrestResult } from './supabase-errors';
import { type StoredFile } from '../domain/file';
import { type FileRepository, type OwnerFilesQuery, type PublicFileRef } from '../domain/ports';
import { type FileId } from '../domain/types';

/** The table the repository reads and writes. */
export const FILES_TABLE = 'files';
/**
 * `public.files_finalize`: storage check, quota, status flip and `FileUploaded` in one transaction.
 */
export const RPC_FILES_FINALIZE = 'files_finalize';
/** `public.files_quota_used`: bytes of live organization-owned files. */
export const RPC_FILES_QUOTA_USED = 'files_quota_used';
/** `public.files_public_ref`: public fields of a public, ready file, for any caller. */
export const RPC_FILES_PUBLIC_REF = 'files_public_ref';

const QuotaSchema = z.coerce.number().int().nonnegative();

/**
 * `FileRepository` over PostgREST. Construct it with the caller's client (user JWT, or the anon key for
 * visitors) so Row Level Security applies to every row read and write and `files_finalize` checks the
 * caller; only workers (the purge job) pass the service-role client. Single-row writes go through the
 * table; `finalize` calls `files_finalize` so the storage check, the quota check, the status change and
 * the `FileUploaded` outbox row commit together.
 */
export class SupabaseFileRepository implements FileRepository {
  private readonly client: FilesDbClientLike;

  constructor(client: FilesDbClient) {
    this.client = asDbClientLike(client);
  }

  async insert(file: StoredFile): AsyncResult<void> {
    const res: PostgrestResult = await this.client.from(FILES_TABLE).insert(fileToInsertRow(file));
    return res.error === null ? ok() : err(mapSupabaseError(res.error, { op: 'files.insert' }));
  }

  async findById(id: FileId): AsyncResult<StoredFile | null> {
    const res: PostgrestResult = await this.client
      .from(FILES_TABLE)
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (res.error !== null) return err(mapSupabaseError(res.error, { op: 'files.findById', id }));
    if (res.data === null || res.data === undefined) return ok(null);
    return parseFileRow(res.data);
  }

  async findPublicRef(id: FileId): AsyncResult<PublicFileRef | null> {
    const res: PostgrestResult = await this.client.rpc(RPC_FILES_PUBLIC_REF, { p_file_id: id });
    if (res.error !== null) {
      return err(mapSupabaseError(res.error, { op: 'files.findPublicRef', id }));
    }
    return parsePublicFileRef(res.data);
  }

  async finalize(file: StoredFile): AsyncResult<StoredFile> {
    const s = file.snapshot();
    const res: PostgrestResult = await this.client.rpc(RPC_FILES_FINALIZE, {
      p_file_id: s.id,
      p_size: s.sizeBytes,
      p_width: s.width,
      p_height: s.height,
      p_checksum: s.checksum,
    });
    // The SQL function appended FileUploaded inside its transaction; the in-process copy is dropped.
    file.pullEvents();
    if (res.error !== null)
      return err(mapSupabaseError(res.error, { op: 'files.finalize', id: s.id }));
    return parseFileRow(res.data);
  }

  async save(file: StoredFile): AsyncResult<StoredFile> {
    const s = file.snapshot();
    const res: PostgrestResult = await this.client
      .from(FILES_TABLE)
      .update(fileToUpdateRow(file))
      .eq('id', s.id)
      .eq('version', s.version)
      .select('*')
      .maybeSingle();
    if (res.error !== null) return err(mapSupabaseError(res.error, { op: 'files.save', id: s.id }));
    if (res.data === null || res.data === undefined) {
      return err(CommonErrors.Conflict({ id: s.id, expectedVersion: s.version }));
    }
    return parseFileRow(res.data);
  }

  async listForOwner(query: OwnerFilesQuery): AsyncResult<Page<StoredFile>> {
    const cursor = query.page.cursor === undefined ? null : decodeFileCursor(query.page.cursor);
    if (query.page.cursor !== undefined && cursor === null) {
      return err(CommonErrors.ValidationFailed({ field: 'cursor' }));
    }
    let builder = this.client
      .from(FILES_TABLE)
      .select('*')
      .eq('organization_id', query.organizationId)
      .eq('owner_type', query.ownerType)
      .eq('owner_id', query.ownerId);
    if (query.purpose !== undefined) builder = builder.eq('purpose', query.purpose);
    if (query.includeDeleted !== true) builder = builder.neq('status', 'deleted');
    if (cursor !== null) {
      // Both values were validated (ISO timestamp, uuid), so nothing can widen the filter.
      builder = builder.or(
        `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`,
      );
    }
    const res: PostgrestResult = await builder
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(query.page.limit + 1);
    if (res.error !== null) return err(mapSupabaseError(res.error, { op: 'files.listForOwner' }));
    const rows = parseRawFileRows(res.data ?? []);
    if (!rows.ok) return rows;
    const page = pageFromRows(rows.value, query.page.limit, (row) =>
      encodeFileCursor({ createdAt: row.created_at, id: row.id }),
    );
    return ok(pageOf(page.items.map(rowToFile), page.nextCursor));
  }

  async quotaUsed(organizationId: OrganizationId): AsyncResult<number> {
    const res: PostgrestResult = await this.client.rpc(RPC_FILES_QUOTA_USED, {
      p_org: organizationId,
    });
    if (res.error !== null) return err(mapSupabaseError(res.error, { op: 'files.quotaUsed' }));
    const parsed = QuotaSchema.safeParse(res.data);
    return parsed.success
      ? ok(parsed.data)
      : err(CommonErrors.Unexpected({ reason: 'files_quota_used returned a non-number' }));
  }

  async listDeletedBefore(cutoff: Date, limit: number): AsyncResult<readonly StoredFile[]> {
    const res: PostgrestResult = await this.client
      .from(FILES_TABLE)
      .select('*')
      .eq('status', 'deleted')
      .lte('deleted_at', cutoff.toISOString())
      .order('deleted_at', { ascending: true })
      .limit(limit);
    if (res.error !== null)
      return err(mapSupabaseError(res.error, { op: 'files.listDeletedBefore' }));
    return parseFileRows(res.data ?? []);
  }

  async listPendingBefore(cutoff: Date, limit: number): AsyncResult<readonly StoredFile[]> {
    const res: PostgrestResult = await this.client
      .from(FILES_TABLE)
      .select('*')
      .eq('status', 'pending')
      .lte('created_at', cutoff.toISOString())
      .order('created_at', { ascending: true })
      .limit(limit);
    if (res.error !== null)
      return err(mapSupabaseError(res.error, { op: 'files.listPendingBefore' }));
    return parseFileRows(res.data ?? []);
  }

  async remove(ids: readonly FileId[]): AsyncResult<number> {
    if (ids.length === 0) return ok(0);
    const res: PostgrestResult = await this.client
      .from(FILES_TABLE)
      .delete()
      .in('id', [...ids])
      .select('id');
    if (res.error !== null) return err(mapSupabaseError(res.error, { op: 'files.remove' }));
    return ok(Array.isArray(res.data) ? res.data.length : 0);
  }
}

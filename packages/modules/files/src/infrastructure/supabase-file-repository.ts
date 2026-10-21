import { type SupabaseClient } from '@supabase/supabase-js';
import {
  CommonErrors,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { z } from 'zod';
import { fileToInsertRow, fileToUpdateRow, parseFileRow, parseFileRows } from './rows';
import { mapSupabaseError, type PostgrestResult } from './supabase-errors';
import { type StoredFile } from '../domain/file';
import { type FileRepository, type OwnerFilesQuery } from '../domain/ports';
import { type FileId } from '../domain/types';

export const FILES_TABLE = 'files';
export const RPC_FILES_FINALIZE = 'files_finalize';
export const RPC_FILES_QUOTA_USED = 'files_quota_used';

interface Cursor {
  readonly createdAt: string;
  readonly id: string;
}

const QuotaSchema = z.coerce.number().int().nonnegative();

/**
 * `FileRepository` over PostgREST. Single-row writes go through the table under RLS; `finalize` calls
 * the `files_finalize` SQL function so the status change and the `FileUploaded` outbox row commit together.
 */
export class SupabaseFileRepository implements FileRepository {
  constructor(private readonly client: SupabaseClient) {}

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
    const cursor = query.page.cursor === undefined ? null : decodeCursor<Cursor>(query.page.cursor);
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
      builder = builder.or(
        `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`,
      );
    }
    const res: PostgrestResult = await builder
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(query.page.limit + 1);
    if (res.error !== null) return err(mapSupabaseError(res.error, { op: 'files.listForOwner' }));
    const rows = parseFileRows(res.data ?? []);
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value, query.page.limit, (file) => {
        const s = file.snapshot();
        return encodeCursor({ createdAt: s.createdAt.toISOString(), id: s.id });
      }),
    );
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

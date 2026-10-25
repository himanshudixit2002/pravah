import { type FakeSupabase, type FakeTable, type Row } from './fake-supabase-client';
import { type PostgrestResult } from '../supabase-errors';

/**
 * In-process stand-ins for the files SQL functions over a fake `files` table, mirroring the migration:
 * `files_finalize` (state check, size check, status flip, one outbox entry), `files_quota_used` (live
 * organization-owned rows) and `files_public_ref` (public fields of public, ready, live rows only).
 * Permission checks are not emulated; pgTAP covers them against the real functions.
 */
export function registerFilesRpcs(fake: FakeSupabase, table: FakeTable, outbox: string[]): void {
  const find = (id: unknown): Row | undefined => table.rows.find((r) => r.id === id);
  const handlers: Record<string, (args: Record<string, unknown>) => PostgrestResult> = {
    files_finalize: (args) => {
      const row = find(args.p_file_id);
      if (row === undefined) {
        return {
          data: null,
          error: { message: `NOT_FOUND: file ${String(args.p_file_id)} not found` },
        };
      }
      if (typeof args.p_size !== 'number' || args.p_size <= 0) {
        return {
          data: null,
          error: { message: 'VALIDATION_FAILED: size must be a positive integer' },
        };
      }
      if (row.status !== 'pending') {
        return {
          data: null,
          error: { message: `INVALID_STATE_TRANSITION: ${String(row.status)} -> ready` },
        };
      }
      const updated = table.update(row, {
        status: 'ready',
        size_bytes: args.p_size,
        width: args.p_width ?? null,
        height: args.p_height ?? null,
        checksum: args.p_checksum ?? null,
      });
      outbox.push('FileUploaded');
      return { data: updated, error: null };
    },
    files_quota_used: (args) => ({
      data: table.rows
        .filter(
          (r) =>
            r.organization_id === args.p_org &&
            r.owner_user_id === null &&
            r.deleted_at === null &&
            (r.status === 'pending' || r.status === 'ready'),
        )
        .reduce((sum, r) => sum + Number(r.size_bytes), 0),
      error: null,
    }),
    files_public_ref: (args) => {
      const row = find(args.p_file_id);
      const isPublic =
        row?.visibility === 'public' && row.status === 'ready' && row.deleted_at === null;
      return {
        data: isPublic
          ? {
              id: row.id,
              bucket: row.bucket,
              path: row.path,
              content_type: row.content_type,
              width: row.width,
              height: row.height,
            }
          : null,
        error: null,
      };
    },
  };
  for (const [name, handler] of Object.entries(handlers)) fake.rpcs.set(name, handler);
}

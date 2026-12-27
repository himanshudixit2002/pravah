import { createSupabaseFiles, type FilesModule } from '@pravah/files';
import { type SupabaseClient } from '@supabase/supabase-js';
import { type Platform } from '../platform';

export interface FilesClients {
  /** Always the service role: it signs upload/download URLs and reads object metadata (ADR-0121). */
  readonly storageClient: SupabaseClient;
  /** The caller's identity for `files` rows: the user's session, or the anon client for visitors. */
  readonly dbClient: SupabaseClient;
}

/**
 * files with split clients: bytes through the service role (it never touches rows), rows through
 * the caller so RLS and `files_finalize` re-check every row after the use case checked
 * `file.upload`. Visitors get the anon client, for which only `files_public_ref` answers.
 */
export function wireFiles(clients: FilesClients, platform: Platform): FilesModule {
  return createSupabaseFiles({
    storageClient: clients.storageClient,
    dbClient: clients.dbClient,
    ids: platform.ids,
    clock: platform.clock,
  });
}

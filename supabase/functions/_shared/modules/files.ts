import { createSupabaseFiles } from '@pravah/files';
import { withLimit } from '../jobs';
import { type ModuleRegistration } from './types';

/**
 * Job: the two-pass purge (files deleted longer ago than the grace period, then upload intents still
 * pending after 24 h), nightly at 03:00 IST. Workers pass the service role as both clients: the purge
 * hard-deletes rows across tenants, which no RLS policy allows (ADR-0121).
 */
export const filesRegistration: ModuleRegistration = {
  module: 'files',
  jobs: (services) => [
    {
      name: 'storage_cleanup',
      module: 'files',
      schedule: '30 21 * * *',
      description:
        'Remove the bytes and rows of files deleted past the grace period and of abandoned upload intents.',
      run: (input, ctx) =>
        createSupabaseFiles({
          storageClient: services.supabase,
          dbClient: services.supabase,
          ids: services.platform.ids,
          clock: services.platform.clock,
        }).purgeDeletedFiles.execute(withLimit(input), ctx),
    },
  ],
};

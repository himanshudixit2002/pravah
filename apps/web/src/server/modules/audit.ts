import { createAuditModule, type AuditModule } from '@pravah/audit';
import { type SupabaseClient } from '@supabase/supabase-js';
import { type Platform } from '../platform';

/**
 * audit on the user client: `audit_record` derives the actor from the JWT (a user cannot forge an
 * actor, time or event id), and the list/export functions check `audit.view` membership. The
 * sensitive-event handlers and the retention purge run in the worker with the service role.
 */
export function wireAudit(client: SupabaseClient, platform: Platform): AuditModule {
  return createAuditModule({ supabase: client, clock: platform.clock });
}

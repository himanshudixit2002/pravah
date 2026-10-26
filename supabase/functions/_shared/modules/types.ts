import { type AnyEventHandler } from '@pravah/events';
import { type SupabaseClient } from '@supabase/supabase-js';
import { type JobDefinition } from '../jobs';
import { type MessagingAdapters } from '../messaging';
import { type Platform } from '../platform';

/** What the worker builds every module from. */
export interface WorkerServices {
  /** The service role: it bypasses RLS, so it backs worker-side handlers and jobs only. */
  readonly supabase: SupabaseClient;
  readonly platform: Platform;
  readonly messaging: MessagingAdapters;
}

/**
 * One module's contribution to the Edge Functions: its event handlers (run by `event-worker`), its
 * scheduled jobs (run by `scheduled`), or both. Each module has one registry file next to this one;
 * `registrations.ts` lists them. Modules are built inside these factories, never at import time.
 */
export interface ModuleRegistration {
  readonly module: string;
  readonly handlers?: (services: WorkerServices) => readonly AnyEventHandler[];
  readonly jobs?: (services: WorkerServices) => readonly JobDefinition[];
}

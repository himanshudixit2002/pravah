import { type SupabaseClient } from '@supabase/supabase-js';

/**
 * The Supabase clients one request may use. `user` carries the signed-in session (RLS applies);
 * `service` is the service role and bypasses RLS, so a module receives it only for operations its
 * LLD marks worker-only. Public pages use a separate anon-only container (`getPublicContainer`).
 */
export interface RequestClients {
  readonly user: SupabaseClient;
  readonly service: SupabaseClient;
}

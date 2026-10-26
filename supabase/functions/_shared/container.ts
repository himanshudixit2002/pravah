import { EventDispatcher } from '@pravah/events';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { type BaseEnv, type WorkerEnv } from './env';
import { allHandlers } from './events';
import { CORRELATION_HEADER } from './http';
import { createMessagingAdapters } from './messaging';
import { type WorkerServices } from './modules/types';
import { type Platform } from './platform';
import { SqlProcessedEventStore } from './processed-events';
import { PgmqEventQueue } from './queue';
import { type SqlClient } from './sql';
import { DEFAULT_WORKER_POLICY, type EventQueue, type WorkerPolicy } from './worker-core';

/**
 * The service-role client, the only client the worker and the scheduled jobs use: the worker-only
 * SQL functions (`identity_due_deletions`, `notifications_due`, `org_set_verified`, ...) are executable
 * by `service_role` alone. No session persistence or refresh (one request, no user), and the request's
 * correlation id on every call so database logs can be joined to function logs. The function
 * environment has no anon key, so nothing here can fall back to a weaker role.
 */
export function createServiceClient(
  env: Pick<BaseEnv, 'SUPABASE_URL' | 'SUPABASE_SERVICE_ROLE_KEY'>,
  correlationId: string,
  fetchImpl?: typeof fetch,
): SupabaseClient {
  // Built outside the return so its generics take their defaults (the plain `SupabaseClient`)
  // instead of being inferred from the return type, which would widen the schema name.
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      headers: { [CORRELATION_HEADER]: correlationId },
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
    },
  });
  return client;
}

/**
 * The composition root of one request: the service role, the platform with a logger bound to the
 * correlation id, and the channel adapters the environment selects. Modules are built from it by
 * their registry files (`modules/*.ts`), exactly as the web container builds them from its clients.
 */
export function createWorkerServices(
  env: BaseEnv,
  platform: Platform,
  correlationId: string,
): WorkerServices {
  const logger = platform.logger.child({ correlationId });
  return {
    supabase: createServiceClient(env, correlationId),
    platform: { ...platform, logger },
    messaging: createMessagingAdapters(env, logger),
  };
}

/** The database holding pgmq `domain_events`, `outbox_events` and `processed_events`. */
export function queueDatabaseUrl(
  env: Pick<WorkerEnv, 'SUPABASE_DB_URL' | 'WORKER_DB_URL'>,
): string {
  return env.WORKER_DB_URL ?? env.SUPABASE_DB_URL;
}

export function policyFromEnv(env: WorkerEnv): WorkerPolicy {
  return {
    ...DEFAULT_WORKER_POLICY,
    batchSize: env.WORKER_BATCH_SIZE,
    timeBudgetMs: env.WORKER_TIME_BUDGET_MS,
    visibilityTimeoutSeconds: env.WORKER_VISIBILITY_TIMEOUT_SECONDS,
    maxAttempts: env.WORKER_MAX_ATTEMPTS,
  };
}

/** What one event-worker request drains with; `close` ends its database connection. */
export interface WorkerSession {
  readonly queue: EventQueue;
  readonly dispatcher: EventDispatcher;
  close(): Promise<void>;
}

/** Queue and processed-event store share one direct connection; handlers use the service client. */
export function openWorkerSession(services: WorkerServices, sql: SqlClient): WorkerSession {
  return {
    queue: new PgmqEventQueue(sql),
    dispatcher: new EventDispatcher(
      allHandlers(services),
      new SqlProcessedEventStore(sql),
      services.platform.logger,
    ),
    close: () => sql.end(),
  };
}

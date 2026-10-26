import postgres from 'postgres';
import { type SqlClient } from './sql';

/**
 * One short-lived connection per invocation over `SUPABASE_DB_URL` (injected by the CLI locally and
 * by the platform when deployed). `prepare: false` keeps it usable behind Supavisor's transaction
 * pooling; notices are dropped because pgmq and `app.*` emit none the worker acts on.
 */
export function connectPostgres(url: string): SqlClient {
  const sql = postgres(url, {
    max: 1,
    prepare: false,
    idle_timeout: 5,
    connect_timeout: 10,
    onnotice: () => undefined,
  });
  return {
    query: (text, parameters = []) => sql.unsafe(text, [...parameters]),
    end: () => sql.end({ timeout: 5 }),
  };
}

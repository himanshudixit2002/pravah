import { err, ok, type Result } from '@pravah/kernel';
import { z } from 'zod';
import { LOG_LEVELS } from './logger';

/** Blank values count as unset, so an empty provider key keeps the mock adapter (as on web). */
function blankToUndefined(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? undefined : value;
}

const optionalSecret = z.preprocess(blankToUndefined, z.string().min(1).optional());

function boundedInt(min: number, max: number, fallback: number) {
  return z.preprocess(
    blankToUndefined,
    z.coerce.number().int().min(min).max(max).default(fallback),
  );
}

/**
 * Variables every function reads. `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_DB_URL`
 * are injected by the Supabase CLI locally and by the platform when deployed; the rest come from
 * `supabase/functions/.env` locally or `supabase secrets set` when deployed.
 */
export const BaseEnvSchema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  APP_ENV: z.enum(['local', 'test', 'staging', 'production']).default('local'),
  LOG_LEVEL: z.preprocess(blankToUndefined, z.enum(LOG_LEVELS).default('info')),
  PUSH_PROVIDER: z.preprocess(blankToUndefined, z.enum(['mock', 'expo']).default('mock')),
  EXPO_ACCESS_TOKEN: optionalSecret,
  EMAIL_PROVIDER: z.preprocess(blankToUndefined, z.enum(['mock']).default('mock')),
  SMS_PROVIDER: z.preprocess(blankToUndefined, z.enum(['mock']).default('mock')),
  WHATSAPP_PROVIDER: z.preprocess(blankToUndefined, z.enum(['mock']).default('mock')),
});
export type BaseEnv = z.infer<typeof BaseEnvSchema>;

/** Functions pg_cron invokes share one secret, sent in `X-Job-Secret` (see `supabase/seed/cron.sql`). */
export const JobEnvSchema = BaseEnvSchema.extend({
  JOB_SECRET: z.string().min(16, 'must be at least 16 characters'),
});
export type JobEnv = z.infer<typeof JobEnvSchema>;

const postgresUrl = z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgres:// URL');

/** The event worker also talks to Postgres directly: pgmq is not exposed through PostgREST. */
export const WorkerEnvSchema = JobEnvSchema.extend({
  SUPABASE_DB_URL: postgresUrl,
  /**
   * Where the queue lives when not `SUPABASE_DB_URL`: a dedicated worker role or pooler URL in
   * production, a throwaway database in `scripts/functions-smoke.sh`.
   */
  WORKER_DB_URL: z.preprocess(blankToUndefined, postgresUrl.optional()),
  WORKER_BATCH_SIZE: boundedInt(1, 100, 25),
  WORKER_TIME_BUDGET_MS: boundedInt(1_000, 120_000, 8_000),
  WORKER_VISIBILITY_TIMEOUT_SECONDS: boundedInt(10, 3_600, 60),
  WORKER_MAX_ATTEMPTS: boundedInt(1, 50, 10),
});
export type WorkerEnv = z.infer<typeof WorkerEnvSchema>;

/** Names every invalid variable and why, never its value. */
export class InvalidEnvironmentError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Invalid function environment: ${problems.join('; ')}`);
    this.name = 'InvalidEnvironmentError';
  }
}

export function parseEnv<S extends z.ZodType>(
  schema: S,
  source: Readonly<Record<string, string | undefined>>,
): Result<z.output<S>, InvalidEnvironmentError> {
  const parsed = schema.safeParse(source);
  if (parsed.success) return ok(parsed.data);
  const problems = parsed.error.issues.map(
    (issue) => `${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`,
  );
  return err(new InvalidEnvironmentError(problems));
}

import { describe, expect, it } from 'vitest';
import { JobEnvSchema, WorkerEnvSchema, parseEnv } from './env';

const base = {
  SUPABASE_URL: 'http://kong:8000',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
  JOB_SECRET: 'pravah-local-job-secret-0000000000',
  SUPABASE_DB_URL: 'postgresql://postgres:postgres@db:5432/postgres',
};

describe('parseEnv', () => {
  it('applies the defaults of every optional setting', () => {
    const env = parseEnv(WorkerEnvSchema, base);
    expect(env.ok).toBe(true);
    if (env.ok) {
      expect(env.value).toMatchObject({
        APP_ENV: 'local',
        LOG_LEVEL: 'info',
        PUSH_PROVIDER: 'mock',
        EMAIL_PROVIDER: 'mock',
        WORKER_BATCH_SIZE: 25,
        WORKER_TIME_BUDGET_MS: 8000,
        WORKER_VISIBILITY_TIMEOUT_SECONDS: 60,
        WORKER_MAX_ATTEMPTS: 10,
      });
      expect(env.value.EXPO_ACCESS_TOKEN).toBeUndefined();
    }
  });

  it('treats blank values as unset and coerces numbers', () => {
    const env = parseEnv(WorkerEnvSchema, {
      ...base,
      EXPO_ACCESS_TOKEN: '',
      LOG_LEVEL: ' ',
      WORKER_BATCH_SIZE: '10',
      WORKER_TIME_BUDGET_MS: '',
      PUSH_PROVIDER: 'expo',
    });
    expect(env.ok && env.value).toMatchObject({
      LOG_LEVEL: 'info',
      WORKER_BATCH_SIZE: 10,
      WORKER_TIME_BUDGET_MS: 8000,
      PUSH_PROVIDER: 'expo',
    });
  });

  it('names every bad variable and never echoes a value', () => {
    const env = parseEnv(WorkerEnvSchema, {
      ...base,
      JOB_SECRET: 'too-short',
      SUPABASE_DB_URL: 'mysql://nope',
      WORKER_BATCH_SIZE: '1000',
      PUSH_PROVIDER: 'pigeon',
    });
    expect(env.ok).toBe(false);
    if (!env.ok) {
      const keys = env.error.problems.map((p) => p.split(':')[0]);
      expect(keys).toEqual(
        expect.arrayContaining([
          'JOB_SECRET',
          'SUPABASE_DB_URL',
          'WORKER_BATCH_SIZE',
          'PUSH_PROVIDER',
        ]),
      );
      expect(env.error.message).not.toContain('too-short');
      expect(env.error.message).not.toContain('mysql://nope');
    }
  });

  it('requires the job secret for cron-invoked functions only', () => {
    expect(parseEnv(JobEnvSchema, { ...base, JOB_SECRET: undefined }).ok).toBe(false);
    expect(parseEnv(JobEnvSchema, { ...base, SUPABASE_DB_URL: undefined }).ok).toBe(true);
  });
});

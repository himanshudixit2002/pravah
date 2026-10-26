import { describe, expect, it } from 'vitest';
import { testServices } from './__tests__/services';
import { RecordingSql, testPlatform } from './__tests__/support';
import {
  createWorkerServices,
  openWorkerSession,
  policyFromEnv,
  queueDatabaseUrl,
} from './container';
import { WorkerEnvSchema, parseEnv } from './env';
import { PgmqEventQueue } from './queue';
import { DEFAULT_WORKER_POLICY } from './worker-core';

const env = parseEnv(WorkerEnvSchema, {
  SUPABASE_URL: 'http://127.0.0.1:9',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
  JOB_SECRET: 'a-sufficiently-long-secret',
  SUPABASE_DB_URL: 'postgresql://postgres:postgres@127.0.0.1:9/postgres',
  WORKER_BATCH_SIZE: '5',
  WORKER_TIME_BUDGET_MS: '3000',
  WORKER_VISIBILITY_TIMEOUT_SECONDS: '30',
  WORKER_MAX_ATTEMPTS: '4',
});

describe('policyFromEnv', () => {
  it('takes the tuning from the environment and keeps the default backoff', () => {
    if (!env.ok) throw new Error('fixture must parse');
    expect(policyFromEnv(env.value)).toEqual({
      batchSize: 5,
      timeBudgetMs: 3000,
      visibilityTimeoutSeconds: 30,
      maxAttempts: 4,
      backoffBaseSeconds: DEFAULT_WORKER_POLICY.backoffBaseSeconds,
      backoffMaxSeconds: DEFAULT_WORKER_POLICY.backoffMaxSeconds,
    });
  });
});

describe('queueDatabaseUrl', () => {
  it('uses SUPABASE_DB_URL unless WORKER_DB_URL points the queue elsewhere', () => {
    const db = 'postgresql://postgres:postgres@db:5432/postgres';
    expect(queueDatabaseUrl({ SUPABASE_DB_URL: db, WORKER_DB_URL: undefined })).toBe(db);
    expect(
      queueDatabaseUrl({ SUPABASE_DB_URL: db, WORKER_DB_URL: 'postgresql://worker@pooler/db' }),
    ).toBe('postgresql://worker@pooler/db');
  });
});

describe('createWorkerServices', () => {
  it('binds the correlation id to the logger every module receives', () => {
    if (!env.ok) throw new Error('fixture must parse');
    const platform = testPlatform();
    const services = createWorkerServices(env.value, platform, 'corr-container-1');
    services.platform.logger.info('hello');
    expect(platform.logger.records[0]?.fields).toEqual({ correlationId: 'corr-container-1' });
    expect(services.platform.clock).toBe(platform.clock);
    expect(typeof services.supabase.from).toBe('function');
  });
});

describe('openWorkerSession', () => {
  it('routes every registered handler and closes its connection', async () => {
    const sql = new RecordingSql();
    const session = openWorkerSession(testServices(), sql);
    expect(session.queue).toBeInstanceOf(PgmqEventQueue);
    expect(
      session.dispatcher
        .handlersFor('InvoiceIssued')
        .map((h) => h.name)
        .sort(),
    ).toEqual([
      'accounting.onInvoiceIssued',
      'customers.stats.invoice_issued',
      'inventory.onInvoiceIssued',
      'notifications.invoice-issued',
      'reporting.onInvoiceIssued',
      'tax.invoice-issued',
    ]);
    await session.close();
    expect(sql.ended).toBe(true);
  });
});

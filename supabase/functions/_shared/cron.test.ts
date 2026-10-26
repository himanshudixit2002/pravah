import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { testServices } from './__tests__/services';
import { allJobs } from './events';

function read(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
}

const cronSql = read('../../seed/cron.sql');

/** `('job_name', 'schedule')` rows of the scheduled-jobs block. */
function scheduledRows(): Record<string, string> {
  const block = /as jobs\(job, schedule\)/.exec(cronSql);
  expect(block).not.toBeNull();
  const listing = cronSql.slice(0, block?.index ?? 0).split('Scheduled jobs:')[1] ?? '';
  const rows: Record<string, string> = {};
  for (const [, job, schedule] of listing.matchAll(/\('([a-z0-9_]+)', '([^']+)'\)/g)) {
    if (job !== undefined && schedule !== undefined) rows[job] = schedule;
  }
  return rows;
}

describe('supabase/seed/cron.sql', () => {
  it('schedules exactly the registered jobs, on the schedules the registry declares', () => {
    const registry = Object.fromEntries(allJobs(testServices()).map((j) => [j.name, j.schedule]));
    expect(scheduledRows()).toEqual(registry);
  });

  it('runs the event worker every 10 seconds', () => {
    expect(cronSql).toContain(
      "cron.schedule('pravah-event-worker', '10 seconds',\n    format(v_command, '/event-worker'",
    );
  });

  it('is a no-op where pg_cron, pg_net or Vault is missing', () => {
    for (const extension of ['pg_cron', 'pg_net', 'supabase_vault']) {
      expect(cronSql).toContain(`extname = '${extension}'`);
    }
    expect(cronSql).toMatch(/raise notice[^;]*missing[^;]*;\s*return;/);
  });

  it('seeds the same local job secret as supabase/functions/.env.example', () => {
    const local = /^JOB_SECRET=(.+)$/m.exec(read('../.env.example'))?.[1];
    expect(local).toBeDefined();
    expect(cronSql).toContain(`('pravah_job_secret', '${local ?? ''}',`);
  });

  it('sends the job secret, a gateway JWT and a correlation id with every call', () => {
    expect(cronSql).toContain("'X-Job-Secret', (select decrypted_secret");
    expect(cronSql).toContain("'Authorization', 'Bearer ' || (select decrypted_secret");
    expect(cronSql).toContain("'X-Correlation-Id', %L");
  });
});

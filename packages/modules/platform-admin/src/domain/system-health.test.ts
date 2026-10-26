import { describe, expect, it } from 'vitest';
import { assessSystemHealth, worstLevel, type SystemHealthSnapshot } from './system-health';

const NOW = new Date('2026-06-06T12:00:00.000Z');

function snapshot(overrides: Partial<SystemHealthSnapshot> = {}): SystemHealthSnapshot {
  return {
    generatedAt: NOW,
    queue: { available: true, depth: 3, oldestMessageAgeSeconds: 2, totalMessages: 900 },
    outbox: { undispatched: 3, failed: 0, oldestUndispatchedAt: new Date(NOW.getTime() - 10_000) },
    cron: { available: true, failuresLast24h: 0, recentRuns: [] },
    jobs: [
      {
        name: 'voucher_expiry',
        lastStatus: 'ok',
        lastStartedAt: new Date(NOW.getTime() - 60_000),
        lastFinishedAt: new Date(NOW.getTime() - 50_000),
        failuresLast24h: 0,
        running: 0,
      },
    ],
    ...overrides,
  };
}

function levels(s: SystemHealthSnapshot): Record<string, string> {
  return Object.fromEntries(assessSystemHealth(s).checks.map((c) => [c.key, c.level]));
}

describe('assessSystemHealth', () => {
  it('is all green for a quiet system', () => {
    const report = assessSystemHealth(snapshot());
    expect(report.overall).toBe('ok');
    expect(report.checks.map((c) => c.key)).toEqual([
      'queue_depth',
      'outbox_backlog',
      'outbox_failures',
      'cron_failures',
      'job_failures',
      'stuck_jobs',
    ]);
  });

  it('reports missing extensions as unknown, not as broken', () => {
    const report = assessSystemHealth(
      snapshot({
        queue: {
          available: false,
          depth: null,
          oldestMessageAgeSeconds: null,
          totalMessages: null,
        },
        cron: { available: false, failuresLast24h: 0, recentRuns: [] },
      }),
    );
    expect(levels(report.snapshot)).toMatchObject({
      queue_depth: 'unknown',
      cron_failures: 'unknown',
    });
    expect(report.overall).toBe('unknown');
  });

  it('grades the outbox by backlog size and age, and failures by count', () => {
    expect(
      levels(snapshot({ outbox: { undispatched: 150, failed: 0, oldestUndispatchedAt: NOW } }))
        .outbox_backlog,
    ).toBe('warn');
    expect(
      levels(snapshot({ outbox: { undispatched: 5_000, failed: 0, oldestUndispatchedAt: NOW } }))
        .outbox_backlog,
    ).toBe('critical');
    const stale = new Date(NOW.getTime() - 31 * 60_000);
    expect(
      levels(snapshot({ outbox: { undispatched: 2, failed: 0, oldestUndispatchedAt: stale } }))
        .outbox_backlog,
    ).toBe('critical');
    expect(
      levels(snapshot({ outbox: { undispatched: 2, failed: 3, oldestUndispatchedAt: NOW } }))
        .outbox_failures,
    ).toBe('warn');
    const failing = assessSystemHealth(
      snapshot({ outbox: { undispatched: 60, failed: 60, oldestUndispatchedAt: NOW } }),
    );
    expect(failing.overall).toBe('critical');
  });

  it('grades queue depth, cron failures, failed and stuck jobs', () => {
    expect(
      levels(
        snapshot({
          queue: { available: true, depth: 20_000, oldestMessageAgeSeconds: 1, totalMessages: 1 },
        }),
      ).queue_depth,
    ).toBe('critical');
    expect(
      levels(snapshot({ cron: { available: true, failuresLast24h: 2, recentRuns: [] } }))
        .cron_failures,
    ).toBe('warn');
    const report = assessSystemHealth(
      snapshot({
        jobs: [
          {
            name: 'a_job',
            lastStatus: 'failed',
            lastStartedAt: NOW,
            lastFinishedAt: NOW,
            failuresLast24h: 1,
            running: 0,
          },
          {
            name: 'b_job',
            lastStatus: 'running',
            lastStartedAt: new Date(NOW.getTime() - 2 * 3_600_000),
            lastFinishedAt: null,
            failuresLast24h: 0,
            running: 1,
          },
        ],
      }),
    );
    const byKey = Object.fromEntries(report.checks.map((c) => [c.key, c]));
    expect(byKey.job_failures).toMatchObject({ level: 'warn', value: 1, subjects: ['a_job'] });
    expect(byKey.stuck_jobs).toMatchObject({ level: 'warn', value: 1, subjects: ['b_job'] });
    expect(report.overall).toBe('warn');
  });

  it('ranks levels ok < unknown < warn < critical', () => {
    expect(worstLevel([])).toBe('ok');
    expect(worstLevel(['ok', 'unknown'])).toBe('unknown');
    expect(worstLevel(['unknown', 'warn', 'ok'])).toBe('warn');
    expect(worstLevel(['warn', 'critical'])).toBe('critical');
  });
});

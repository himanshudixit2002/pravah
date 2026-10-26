/** Raw facts the `SystemHealthProbe` reads; `available: false` when an extension is missing. */
export interface QueueHealth {
  readonly available: boolean;
  readonly depth: number | null;
  readonly oldestMessageAgeSeconds: number | null;
  readonly totalMessages: number | null;
}

export interface OutboxHealth {
  readonly undispatched: number;
  /** Undispatched events whose last delivery attempt failed (retryable from the console). */
  readonly failed: number;
  readonly oldestUndispatchedAt: Date | null;
}

export interface CronRun {
  readonly jobName: string;
  readonly status: string;
  readonly startedAt: Date | null;
  readonly finishedAt: Date | null;
  readonly message: string | null;
}

export interface CronHealth {
  readonly available: boolean;
  readonly failuresLast24h: number;
  readonly recentRuns: readonly CronRun[];
}

/** The latest `admin_jobs` facts per job name. */
export interface JobHealth {
  readonly name: string;
  readonly lastStatus: 'running' | 'ok' | 'failed';
  readonly lastStartedAt: Date;
  readonly lastFinishedAt: Date | null;
  readonly failuresLast24h: number;
  readonly running: number;
}

export interface SystemHealthSnapshot {
  readonly generatedAt: Date;
  readonly queue: QueueHealth;
  readonly outbox: OutboxHealth;
  readonly cron: CronHealth;
  readonly jobs: readonly JobHealth[];
}

export const HEALTH_LEVELS = ['ok', 'unknown', 'warn', 'critical'] as const;
export type HealthLevel = (typeof HEALTH_LEVELS)[number];

export const HEALTH_CHECK_KEYS = [
  'queue_depth',
  'outbox_backlog',
  'outbox_failures',
  'cron_failures',
  'job_failures',
  'stuck_jobs',
] as const;
export type HealthCheckKey = (typeof HEALTH_CHECK_KEYS)[number];

export interface HealthCheck {
  readonly key: HealthCheckKey;
  readonly level: HealthLevel;
  /** The number the level was decided from (null when unknown). */
  readonly value: number | null;
  /** Job names involved, for the job checks. */
  readonly subjects: readonly string[];
}

export interface HealthThresholds {
  readonly queueDepthWarn: number;
  readonly queueDepthCritical: number;
  readonly outboxBacklogWarn: number;
  readonly outboxBacklogCritical: number;
  readonly outboxAgeWarnSeconds: number;
  readonly outboxAgeCriticalSeconds: number;
  readonly failedEventsCritical: number;
  readonly stuckJobMinutes: number;
}

export const DEFAULT_HEALTH_THRESHOLDS: HealthThresholds = {
  queueDepthWarn: 1_000,
  queueDepthCritical: 10_000,
  outboxBacklogWarn: 100,
  outboxBacklogCritical: 1_000,
  outboxAgeWarnSeconds: 300,
  outboxAgeCriticalSeconds: 1_800,
  failedEventsCritical: 50,
  stuckJobMinutes: 60,
};

export interface SystemHealthReport {
  readonly overall: HealthLevel;
  readonly checks: readonly HealthCheck[];
  readonly snapshot: SystemHealthSnapshot;
}

const RANK: Readonly<Record<HealthLevel, number>> = { ok: 0, unknown: 1, warn: 2, critical: 3 };

export function worstLevel(levels: readonly HealthLevel[]): HealthLevel {
  return levels.reduce<HealthLevel>((worst, l) => (RANK[l] > RANK[worst] ? l : worst), 'ok');
}

function tiered(value: number, warn: number, critical: number): HealthLevel {
  if (value >= critical) return 'critical';
  if (value >= warn) return 'warn';
  return 'ok';
}

function check(
  key: HealthCheckKey,
  level: HealthLevel,
  value: number | null,
  subjects: readonly string[] = [],
): HealthCheck {
  return { key, level, value, subjects };
}

/**
 * Turns the probe's facts into traffic lights for the console. A missing queue or cron extension
 * (local databases) reads as `unknown`, never as healthy or broken.
 */
export function assessSystemHealth(
  snapshot: SystemHealthSnapshot,
  thresholds: HealthThresholds = DEFAULT_HEALTH_THRESHOLDS,
): SystemHealthReport {
  const now = snapshot.generatedAt.getTime();
  const { queue, outbox, cron, jobs } = snapshot;
  const queueCheck =
    queue.available && queue.depth !== null
      ? check(
          'queue_depth',
          tiered(queue.depth, thresholds.queueDepthWarn, thresholds.queueDepthCritical),
          queue.depth,
        )
      : check('queue_depth', 'unknown', null);
  const ageSeconds =
    outbox.oldestUndispatchedAt === null
      ? 0
      : Math.max(0, Math.floor((now - outbox.oldestUndispatchedAt.getTime()) / 1000));
  const backlogLevel = worstLevel([
    tiered(outbox.undispatched, thresholds.outboxBacklogWarn, thresholds.outboxBacklogCritical),
    outbox.undispatched === 0
      ? 'ok'
      : tiered(ageSeconds, thresholds.outboxAgeWarnSeconds, thresholds.outboxAgeCriticalSeconds),
  ]);
  const failedLevel =
    outbox.failed === 0
      ? 'ok'
      : outbox.failed >= thresholds.failedEventsCritical
        ? 'critical'
        : 'warn';
  const cronCheck = cron.available
    ? check('cron_failures', cron.failuresLast24h > 0 ? 'warn' : 'ok', cron.failuresLast24h)
    : check('cron_failures', 'unknown', null);
  const failing = jobs.filter((j) => j.failuresLast24h > 0 || j.lastStatus === 'failed');
  const stuck = jobs.filter(
    (j) =>
      j.lastStatus === 'running' &&
      now - j.lastStartedAt.getTime() > thresholds.stuckJobMinutes * 60_000,
  );
  const checks: HealthCheck[] = [
    queueCheck,
    check('outbox_backlog', backlogLevel, outbox.undispatched),
    check('outbox_failures', failedLevel, outbox.failed),
    cronCheck,
    check(
      'job_failures',
      failing.length > 0 ? 'warn' : 'ok',
      failing.length,
      failing.map((j) => j.name),
    ),
    check(
      'stuck_jobs',
      stuck.length > 0 ? 'warn' : 'ok',
      stuck.length,
      stuck.map((j) => j.name),
    ),
  ];
  return { overall: worstLevel(checks.map((c) => c.level)), checks, snapshot };
}

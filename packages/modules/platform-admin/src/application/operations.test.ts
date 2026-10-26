import { describe, expect, it } from 'vitest';
import { createPlatformAdminTestBed } from '../infrastructure/test-bed';

const RUN = '7a7a7a7a-0000-4000-8000-000000000001';

describe('RecordJobRun and ListJobRuns', () => {
  it('records start then finish idempotently, for the service role only', async () => {
    const bed = createPlatformAdminTestBed();
    const record = bed.module.useCases.recordJobRun;
    const started = await record.execute(
      { phase: 'start', id: RUN, name: 'voucher_expiry', meta: { batch: 1 } },
      bed.serviceCtx(),
    );
    expect(started.ok && started.value).toMatchObject({
      id: RUN,
      status: 'running',
      finishedAt: null,
      durationMs: null,
    });
    expect(
      (await record.execute({ phase: 'start', id: RUN, name: 'voucher_expiry' }, bed.serviceCtx()))
        .ok,
    ).toBe(true);
    bed.clock.advance(4_000);
    const finished = await record.execute(
      { phase: 'finish', id: RUN, name: 'voucher_expiry', outcome: 'ok', meta: { expired: 12 } },
      bed.serviceCtx(),
    );
    expect(finished.ok && finished.value).toMatchObject({
      status: 'ok',
      durationMs: 4_000,
      meta: { batch: 1, expired: 12 },
    });
    const repeat = await record.execute(
      { phase: 'finish', id: RUN, name: 'voucher_expiry', outcome: 'ok' },
      bed.serviceCtx(),
    );
    expect(repeat.ok && repeat.value.durationMs).toBe(4_000);
    const flip = await record.execute(
      { phase: 'finish', id: RUN, name: 'voucher_expiry', outcome: 'failed', error: 'late' },
      bed.serviceCtx(),
    );
    expect(flip.ok || flip.error.code).toBe('ADMIN_JOB_RUN_FINISHED');
    const admin = await record.execute({ phase: 'start', name: 'voucher_expiry' }, bed.adminCtx());
    expect(admin.ok || admin.error.code).toBe('FORBIDDEN');
  });

  it('records one-shot runs, requires errors on failure and lists newest first', async () => {
    const bed = createPlatformAdminTestBed();
    const record = bed.module.useCases.recordJobRun;
    const noError = await record.execute(
      {
        phase: 'complete',
        name: 'points_expiry',
        outcome: 'failed',
        startedAt: '2026-06-01T08:59:00.000Z',
      },
      bed.serviceCtx(),
    );
    expect(noError.ok || noError.error.code).toBe('VALIDATION_FAILED');
    await record.execute(
      {
        phase: 'complete',
        name: 'points_expiry',
        outcome: 'failed',
        error: 'timeout',
        startedAt: '2026-06-01T08:59:00.000Z',
      },
      bed.serviceCtx(),
    );
    bed.clock.advance(1000);
    await record.execute({ phase: 'start', name: 'report_refresh' }, bed.serviceCtx());
    const unknown = await record.execute(
      { phase: 'finish', id: RUN, name: 'report_refresh', outcome: 'ok' },
      bed.serviceCtx(),
    );
    expect(unknown.ok || unknown.error.code).toBe('ADMIN_JOB_RUN_NOT_FOUND');
    const all = await bed.module.queries.listJobRuns.execute({}, bed.adminCtx());
    expect(all.ok && all.value.items.map((r) => [r.name, r.status])).toEqual([
      ['report_refresh', 'running'],
      ['points_expiry', 'failed'],
    ]);
    const failed = await bed.module.queries.listJobRuns.execute(
      { status: 'failed' },
      bed.adminCtx(),
    );
    // completed at 09:00:00 (the clock moved on only afterwards), started at 08:59:00
    expect(failed.ok && failed.value.items[0]).toMatchObject({
      error: 'timeout',
      durationMs: 60_000,
    });
  });
});

describe('GetSystemHealth', () => {
  it('grades the in-memory facts and is readable by admins and the service role', async () => {
    const bed = createPlatformAdminTestBed();
    bed.kit.outboxEvent({
      name: 'InvoiceIssued',
      createdAt: new Date('2026-06-01T08:00:00.000Z'),
      lastError: 'handler crashed',
      attempts: 10,
    });
    bed.kit.outboxEvent({ name: 'InvoicePaid', dispatchedAt: bed.clock.now() });
    await bed.module.useCases.recordJobRun.execute(
      {
        phase: 'complete',
        name: 'voucher_expiry',
        outcome: 'failed',
        error: 'db down',
        startedAt: '2026-06-01T08:50:00.000Z',
      },
      bed.serviceCtx(),
    );
    const health = await bed.module.queries.getSystemHealth.execute({}, bed.adminCtx());
    expect(health.ok).toBe(true);
    if (!health.ok) return;
    expect(health.value.outbox).toEqual({
      undispatched: 1,
      failed: 1,
      oldestUndispatchedAt: '2026-06-01T08:00:00.000Z',
    });
    expect(Object.fromEntries(health.value.checks.map((c) => [c.key, c.level]))).toEqual({
      queue_depth: 'unknown',
      outbox_backlog: 'critical',
      outbox_failures: 'warn',
      cron_failures: 'unknown',
      job_failures: 'warn',
      stuck_jobs: 'ok',
    });
    expect(health.value.overall).toBe('critical');
    expect((await bed.module.queries.getSystemHealth.execute({}, bed.serviceCtx())).ok).toBe(true);
    const member = await bed.module.queries.getSystemHealth.execute(
      {},
      bed.userCtx(bed.kit.user().id),
    );
    expect(member.ok || member.error.code).toBe('FORBIDDEN');
  });
});

describe('failed events', () => {
  it('lists failed events and retries one with an audit entry', async () => {
    const bed = createPlatformAdminTestBed();
    const failed = bed.kit.outboxEvent({
      name: 'InvoiceIssued',
      lastError: 'timeout',
      attempts: 10,
    });
    const ok = bed.kit.outboxEvent({ name: 'InvoicePaid' });
    const list = await bed.module.queries.listFailedEvents.execute({}, bed.adminCtx());
    expect(list.ok && list.value.items.map((e) => [e.id, e.attempts, e.lastError])).toEqual([
      [failed.id, 10, 'timeout'],
    ]);
    const retried = await bed.module.useCases.retryFailedEvent.execute(
      { eventId: failed.id },
      bed.adminCtx(),
    );
    expect(retried).toEqual({ ok: true, value: { eventId: failed.id, requeued: false } });
    expect(bed.db.outbox.get(failed.id)).toMatchObject({ attempts: 0, lastError: null });
    expect(bed.audit.trail.entries.at(-1)).toMatchObject({
      action: 'outbox_event.retried',
      subjectId: failed.id,
    });
    const notFailed = await bed.module.useCases.retryFailedEvent.execute(
      { eventId: ok.id },
      bed.adminCtx(),
    );
    expect(notFailed.ok || notFailed.error.code).toBe('ADMIN_EVENT_NOT_FAILED');
    const missing = await bed.module.useCases.retryFailedEvent.execute(
      { eventId: '00000000-0000-4000-8000-0000000000ff' },
      bed.adminCtx(),
    );
    expect(missing.ok || missing.error.code).toBe('ADMIN_EVENT_NOT_FOUND');
  });
});

describe('webhook logs and admin actions', () => {
  it('lists webhook logs newest first with their state', async () => {
    const bed = createPlatformAdminTestBed();
    bed.kit.webhookLog({ eventType: 'payment.captured', processedAt: bed.clock.now() });
    bed.clock.advance(1000);
    bed.kit.webhookLog({ eventType: 'payment.failed', processingError: 'no invoice' });
    bed.clock.advance(1000);
    bed.kit.webhookLog({ eventType: 'refund.processed', provider: 'stripe' });
    const all = await bed.module.queries.listWebhookLogs.execute({}, bed.adminCtx());
    expect(all.ok && all.value.items.map((w) => [w.eventType, w.state])).toEqual([
      ['refund.processed', 'pending'],
      ['payment.failed', 'failed'],
      ['payment.captured', 'processed'],
    ]);
    const failed = await bed.module.queries.listWebhookLogs.execute(
      { state: 'failed', provider: 'razorpay' },
      bed.adminCtx(),
    );
    expect(failed.ok && failed.value.items).toHaveLength(1);
  });

  it('lists admin actions by admin, business and action prefix', async () => {
    const bed = createPlatformAdminTestBed();
    const shop = bed.kit.business({ slug: 'chai-point' });
    await bed.module.useCases.suspendBusiness.execute(
      { organizationId: shop.id, reason: 'Fraud review' },
      bed.adminCtx(),
    );
    await bed.module.useCases.addToBlocklist.execute(
      { kind: 'device', value: 'dev-1', reason: 'Bots' },
      bed.adminCtx(),
    );
    const all = await bed.module.queries.listAdminActions.execute({}, bed.adminCtx());
    expect(all.ok && all.value.items.map((a) => a.action)).toEqual([
      'blocklist_entry.added',
      'organization.suspended',
    ]);
    const forShop = await bed.module.queries.listAdminActions.execute(
      { organizationId: shop.id, actionPrefix: 'organization.' },
      bed.adminCtx(),
    );
    expect(forShop.ok && forShop.value.items.map((a) => a.targetId)).toEqual([shop.id]);
    const byOther = await bed.module.queries.listAdminActions.execute(
      { adminUserId: bed.kit.user().id },
      bed.adminCtx(),
    );
    expect(byOther.ok && byOther.value.items).toEqual([]);
  });
});

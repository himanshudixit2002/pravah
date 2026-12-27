import { describe, expect, it, vi } from 'vitest';
import { noopErrorReporter, ReportingLogger, type ErrorReporter } from './error-reporter';
import { ConsoleLogger, type LogSink } from './logger';
import { parseSentryDsn, parseStackFrames, SentryErrorReporter } from './sentry';

function recordingSink() {
  const lines: { level: string; entry: Record<string, unknown> }[] = [];
  const sink: LogSink = {
    write: (level, line) =>
      lines.push({ level, entry: JSON.parse(line) as Record<string, unknown> }),
  };
  return { sink, lines };
}

describe('ConsoleLogger', () => {
  it('writes JSON lines with inherited fields and drops levels below the minimum', () => {
    const { sink, lines } = recordingSink();
    const logger = new ConsoleLogger({
      sink,
      minLevel: 'info',
      base: { app: 'web' },
      now: () => new Date('2026-10-26T00:00:00Z'),
    });
    const child = logger.child({ correlationId: 'c-1' });
    child.debug('hidden');
    child.warn('slow query', { ms: 812, error: new Error('timeout') });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 'warn',
      entry: {
        time: '2026-10-26T00:00:00.000Z',
        level: 'warn',
        message: 'slow query',
        app: 'web',
        correlationId: 'c-1',
        ms: 812,
      },
    });
    expect(lines[0]?.entry.error).toMatchObject({ name: 'Error', message: 'timeout' });
  });

  it("keeps fields named like the line's own keys as field_<key>", () => {
    const { sink, lines } = recordingSink();
    const logger = new ConsoleLogger({ sink, now: () => new Date('2026-10-26T00:00:00Z') });
    logger.child({ level: 'tenant' }).info('plan changed', { message: 'from billing', time: 3 });
    expect(lines[0]?.entry).toEqual({
      time: '2026-10-26T00:00:00.000Z',
      level: 'info',
      message: 'plan changed',
      field_message: 'from billing',
      field_time: 3,
      field_level: 'tenant',
    });
  });
});

describe('ReportingLogger', () => {
  it('forwards errors with request tags to an enabled reporter, never warnings', async () => {
    const reporter: ErrorReporter = {
      enabled: true,
      captureException: vi.fn().mockResolvedValue(undefined),
      captureMessage: vi.fn().mockResolvedValue(undefined),
    };
    const { sink } = recordingSink();
    const logger = new ReportingLogger(new ConsoleLogger({ sink }), reporter).child({
      correlationId: 'c-9',
      organizationId: 'o-1',
    });
    const failure = new Error('db down');
    logger.warn('degraded');
    logger.error('action failed', { error: failure, action: 'save' });
    logger.error('plain message');
    expect(reporter.captureException).toHaveBeenCalledWith(
      failure,
      expect.objectContaining({ tags: { correlationId: 'c-9', organizationId: 'o-1' } }),
    );
    expect(reporter.captureMessage).toHaveBeenCalledWith(
      'plain message',
      'error',
      expect.anything(),
    );
    expect(reporter.captureException).toHaveBeenCalledTimes(1);
  });

  it('keeps a field named message next to the reported message', () => {
    const reporter: ErrorReporter = {
      enabled: true,
      captureException: vi.fn().mockResolvedValue(undefined),
      captureMessage: vi.fn().mockResolvedValue(undefined),
    };
    const { sink } = recordingSink();
    new ReportingLogger(new ConsoleLogger({ sink }), reporter).error('charge failed', {
      message: 'card declined',
    });
    expect(reporter.captureMessage).toHaveBeenCalledWith('charge failed', 'error', {
      tags: {},
      extra: { field_message: 'card declined', message: 'charge failed' },
    });
  });

  it('is silent with the no-op reporter', () => {
    const { sink, lines } = recordingSink();
    new ReportingLogger(new ConsoleLogger({ sink }), noopErrorReporter).error('logged only');
    expect(lines).toHaveLength(1);
  });
});

describe('Sentry adapter', () => {
  it('parses DSNs, including path prefixes, and rejects malformed ones', () => {
    expect(parseSentryDsn('https://pub@o1.ingest.sentry.io/42')).toEqual({
      publicKey: 'pub',
      projectId: '42',
      envelopeUrl: 'https://o1.ingest.sentry.io/api/42/envelope/',
    });
    expect(parseSentryDsn('https://pub@sentry.example.com/relay/7')?.envelopeUrl).toBe(
      'https://sentry.example.com/relay/api/7/envelope/',
    );
    expect(parseSentryDsn('https://o1.ingest.sentry.io/42')).toBeNull();
    expect(parseSentryDsn('nonsense')).toBeNull();
  });

  it('parses V8 stack frames oldest first', () => {
    const frames = parseStackFrames(
      'Error: x\n    at inner (/app/src/a.ts:10:5)\n    at /app/node_modules/lib/b.js:3:1',
    );
    expect(frames).toEqual([
      { function: '?', filename: '/app/node_modules/lib/b.js', lineno: 3, colno: 1, in_app: false },
      { function: 'inner', filename: '/app/src/a.ts', lineno: 10, colno: 5, in_app: true },
    ]);
  });

  it('posts one envelope per exception and swallows transport failures', async () => {
    const dsn = parseSentryDsn('https://pub@o1.ingest.sentry.io/42');
    if (!dsn) throw new Error('dsn');
    const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const reporter = new SentryErrorReporter({
      dsn,
      environment: 'test',
      fetch,
      now: () => new Date('2026-10-26T00:00:00Z'),
      eventId: () => 'e'.repeat(32),
    });
    await reporter.captureException(new Error('boom'), { tags: { correlationId: 'c-1' } });
    const [url, init] = fetch.mock.calls[0] as [
      string,
      { headers: Record<string, string>; body: string },
    ];
    expect(url).toBe('https://o1.ingest.sentry.io/api/42/envelope/');
    expect(init.headers['X-Sentry-Auth']).toContain('sentry_key=pub');
    const [header, item, event] = init.body
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(header).toEqual({ event_id: 'e'.repeat(32), sent_at: '2026-10-26T00:00:00.000Z' });
    expect(item).toEqual({ type: 'event' });
    expect(event).toMatchObject({
      level: 'error',
      environment: 'test',
      tags: { correlationId: 'c-1' },
      exception: { values: [{ type: 'Error', value: 'boom' }] },
    });

    const onTransportError = vi.fn();
    const broken = new SentryErrorReporter({
      dsn,
      environment: 'test',
      fetch: vi.fn().mockRejectedValue(new Error('offline')),
      onTransportError,
    });
    await expect(broken.captureMessage('hello', 'warn')).resolves.toBeUndefined();
    expect(onTransportError).toHaveBeenCalledWith(expect.objectContaining({ status: null }));
  });
});

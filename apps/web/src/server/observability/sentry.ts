import { type LogLevel } from '@pravah/kernel';
import { type ErrorContext, type ErrorReporter } from './error-reporter';

/**
 * Sentry adapter over Sentry's public envelope HTTP API: no SDK dependency, works in Node and in
 * Route Handlers. One event per call; the SDK's breadcrumbs and sampling are deliberately absent.
 */

export interface SentryDsn {
  readonly publicKey: string;
  readonly projectId: string;
  /** `https://o1.ingest.sentry.io/api/42/envelope/` */
  readonly envelopeUrl: string;
}

/** `https://<key>@<host>[/<path>]/<projectId>` → the parts the envelope endpoint needs. */
export function parseSentryDsn(dsn: string): SentryDsn | null {
  let url: URL;
  try {
    url = new URL(dsn);
  } catch {
    return null;
  }
  const segments = url.pathname.split('/').filter(Boolean);
  const projectId = segments.pop();
  if (!url.username || !projectId || !/^\d+$/.test(projectId)) return null;
  const prefix = segments.length > 0 ? `/${segments.join('/')}` : '';
  return {
    publicKey: decodeURIComponent(url.username),
    projectId,
    envelopeUrl: `${url.protocol}//${url.host}${prefix}/api/${projectId}/envelope/`,
  };
}

export interface StackFrame {
  readonly function: string;
  readonly filename: string;
  readonly lineno: number;
  readonly colno: number;
  readonly in_app: boolean;
}

const FRAME_PATTERN = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/;

/** V8 stack lines → Sentry frames, oldest call first as Sentry expects. */
export function parseStackFrames(stack: string | undefined): StackFrame[] {
  if (!stack) return [];
  const frames: StackFrame[] = [];
  for (const line of stack.split('\n')) {
    const match = FRAME_PATTERN.exec(line);
    if (!match) continue;
    const [, fn, filename = '', lineno = '0', colno = '0'] = match;
    frames.push({
      function: fn ?? '?',
      filename,
      lineno: Number(lineno),
      colno: Number(colno),
      in_app: !filename.includes('node_modules') && !filename.startsWith('node:'),
    });
  }
  return frames.reverse();
}

export type FetchLike = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number }>;

export interface SentryReporterOptions {
  readonly dsn: SentryDsn;
  readonly environment: string;
  readonly release?: string | undefined;
  readonly fetch: FetchLike;
  readonly now?: () => Date;
  readonly eventId?: () => string;
  /** Called when Sentry rejects or is unreachable; reporting itself never throws. */
  readonly onTransportError?: (detail: { status: number | null; error?: unknown }) => void;
}

const SENTRY_LEVELS: Record<LogLevel, string> = {
  debug: 'debug',
  info: 'info',
  warn: 'warning',
  error: 'error',
};

export class SentryErrorReporter implements ErrorReporter {
  readonly enabled = true;
  private readonly now: () => Date;
  private readonly eventId: () => string;

  constructor(private readonly options: SentryReporterOptions) {
    this.now = options.now ?? (() => new Date());
    this.eventId = options.eventId ?? (() => crypto.randomUUID().replaceAll('-', ''));
  }

  captureException(error: unknown, context: ErrorContext = {}): Promise<void> {
    const exception =
      error instanceof Error
        ? {
            type: error.name,
            value: error.message,
            stacktrace: { frames: parseStackFrames(error.stack) },
          }
        : { type: 'NonError', value: String(error), stacktrace: { frames: [] } };
    return this.send({ level: 'error', exception: { values: [exception] } }, context);
  }

  captureMessage(message: string, level: LogLevel, context: ErrorContext = {}): Promise<void> {
    return this.send({ level: SENTRY_LEVELS[level], message: { formatted: message } }, context);
  }

  /** The envelope: a header line, an item header line and the event line. */
  buildEnvelope(event: Record<string, unknown>, context: ErrorContext): string {
    const now = this.now();
    const eventId = this.eventId();
    const payload = {
      event_id: eventId,
      timestamp: now.getTime() / 1000,
      platform: 'node',
      logger: 'pravah-web',
      environment: this.options.environment,
      ...(this.options.release ? { release: this.options.release } : {}),
      tags: context.tags ?? {},
      extra: context.extra ?? {},
      ...event,
    };
    return [
      JSON.stringify({ event_id: eventId, sent_at: now.toISOString() }),
      JSON.stringify({ type: 'event' }),
      JSON.stringify(payload, (_key, value: unknown) =>
        typeof value === 'bigint' ? value.toString() : value,
      ),
    ].join('\n');
  }

  private async send(event: Record<string, unknown>, context: ErrorContext): Promise<void> {
    const { dsn } = this.options;
    try {
      const response = await this.options.fetch(dsn.envelopeUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-sentry-envelope',
          'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=pravah-web/1.0`,
        },
        body: this.buildEnvelope(event, context),
      });
      if (!response.ok) this.options.onTransportError?.({ status: response.status });
    } catch (error) {
      this.options.onTransportError?.({ status: null, error });
    }
  }
}

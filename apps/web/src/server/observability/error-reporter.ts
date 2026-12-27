import { type LogFields, type LogLevel, type Logger } from '@pravah/kernel';
import { withoutReservedKeys } from './logger';

/**
 * Error-reporting port. The Sentry adapter implements it when `SENTRY_DSN` is set; otherwise the
 * no-op adapter keeps the app running with zero keys (errors still reach the logs).
 */
export interface ErrorContext {
  readonly tags?: Readonly<Record<string, string>>;
  readonly extra?: LogFields;
}

export interface ErrorReporter {
  readonly enabled: boolean;
  captureException(error: unknown, context?: ErrorContext): Promise<void>;
  captureMessage(message: string, level: LogLevel, context?: ErrorContext): Promise<void>;
}

export const noopErrorReporter: ErrorReporter = {
  enabled: false,
  captureException: () => Promise.resolve(),
  captureMessage: () => Promise.resolve(),
};

const TAG_KEYS = ['correlationId', 'organizationId', 'actorId', 'route'] as const;

function tagsFrom(fields: LogFields): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const key of TAG_KEYS) {
    const value = fields[key];
    if (typeof value === 'string' && value) tags[key] = value;
  }
  return tags;
}

/**
 * A `Logger` that also forwards `error` lines to the reporter, with the request's correlation,
 * organization and actor ids as tags. Reporting failures never break the caller.
 */
export class ReportingLogger implements Logger {
  constructor(
    private readonly inner: Logger,
    private readonly reporter: ErrorReporter,
    private readonly fields: LogFields = {},
  ) {}

  debug(message: string, fields?: LogFields): void {
    this.inner.debug(message, fields);
  }

  info(message: string, fields?: LogFields): void {
    this.inner.info(message, fields);
  }

  warn(message: string, fields?: LogFields): void {
    this.inner.warn(message, fields);
  }

  error(message: string, fields: LogFields = {}): void {
    this.inner.error(message, fields);
    if (!this.reporter.enabled) return;
    const merged = { ...this.fields, ...fields };
    const cause = merged.error;
    const context: ErrorContext = {
      tags: tagsFrom(merged),
      extra: { ...withoutReservedKeys(merged, ['message']), message },
    };
    const report =
      cause instanceof Error
        ? this.reporter.captureException(cause, context)
        : this.reporter.captureMessage(message, 'error', context);
    report.catch((reportError: unknown) => {
      this.inner.warn('error report failed', { error: reportError });
    });
  }

  child(fields: LogFields): Logger {
    return new ReportingLogger(this.inner.child(fields), this.reporter, {
      ...this.fields,
      ...fields,
    });
  }
}

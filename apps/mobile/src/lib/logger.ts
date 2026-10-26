import { type LogFields, type LogLevel, type LogRecord, type Logger } from '@pravah/kernel';

/** Where log records go: the console for warnings and errors, a ring buffer for diagnostics. */
export interface LogSink {
  write(record: LogRecord): void;
}

/** Port for crash and error reporting (Sentry in production; see NEEDS.md). */
export interface ErrorReporter {
  capture(error: unknown, context?: LogFields): void;
  setUser(userId: string | null): void;
}

/**
 * Keeps the last records in memory so a support screen (or an error report) can include what
 * happened just before a failure, without printing debug noise on device.
 */
export class RingBufferSink implements LogSink {
  private readonly records: LogRecord[] = [];

  constructor(private readonly capacity = 200) {}

  write(record: LogRecord): void {
    this.records.push(record);
    if (this.records.length > this.capacity) this.records.shift();
  }

  snapshot(): readonly LogRecord[] {
    return [...this.records];
  }
}

/** Warnings and errors reach the console (and LogBox in development); everything is buffered. */
export class ConsoleSink implements LogSink {
  constructor(private readonly buffer: RingBufferSink) {}

  write(record: LogRecord): void {
    this.buffer.write(record);
    if (record.level === 'error') console.error(`[pravah] ${record.message}`, record.fields);
    else if (record.level === 'warn') console.warn(`[pravah] ${record.message}`, record.fields);
  }
}

/** Kernel `Logger` adapter: structured records with inherited fields (correlation id, actor). */
export class AppLogger implements Logger {
  constructor(
    private readonly sink: LogSink,
    private readonly base: LogFields = {},
  ) {}

  debug(message: string, fields?: LogFields): void {
    this.log('debug', message, fields);
  }

  info(message: string, fields?: LogFields): void {
    this.log('info', message, fields);
  }

  warn(message: string, fields?: LogFields): void {
    this.log('warn', message, fields);
  }

  error(message: string, fields?: LogFields): void {
    this.log('error', message, fields);
  }

  child(fields: LogFields): Logger {
    return new AppLogger(this.sink, { ...this.base, ...fields });
  }

  private log(level: LogLevel, message: string, fields: LogFields = {}): void {
    this.sink.write({ level, message, fields: { ...this.base, ...fields } });
  }
}

/** How many recent log lines travel with an error report. */
const BREADCRUMB_COUNT = 20;

/**
 * The working error reporter until the Sentry SDK is installed (NEEDS.md): errors go to the
 * logger with the signed-in user and the last log lines attached, so nothing is swallowed and a
 * report shows what led up to it.
 */
export class LoggerErrorReporter implements ErrorReporter {
  private userId: string | null = null;

  constructor(
    private readonly logger: Logger,
    private readonly recentRecords: () => readonly LogRecord[] = () => [],
  ) {}

  capture(error: unknown, context: LogFields = {}): void {
    const description =
      error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack ?? null }
        : { message: String(error) };
    const breadcrumbs = this.recentRecords()
      .slice(-BREADCRUMB_COUNT)
      .map((record) => `${record.level}: ${record.message}`);
    this.logger.error('captured error', {
      ...context,
      ...description,
      userId: this.userId,
      breadcrumbs,
    });
  }

  setUser(userId: string | null): void {
    this.userId = userId;
  }
}

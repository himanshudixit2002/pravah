export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogFields = Readonly<Record<string, unknown>>;

/** Port: structured logging. Adapters (console, Sentry, OpenTelemetry) live in apps and Edge Functions. */
export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  /** Returns a logger that attaches these fields (for example correlationId) to every line. */
  child(fields: LogFields): Logger;
}

export const noopLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => noopLogger,
};

export interface LogRecord {
  readonly level: LogLevel;
  readonly message: string;
  readonly fields: LogFields;
}

/** Collects records in memory; used by tests to assert on logging and by the demo seed. */
export class MemoryLogger implements Logger {
  readonly records: LogRecord[] = [];

  constructor(private readonly base: LogFields = {}) {}

  debug(message: string, fields: LogFields = {}): void {
    this.push('debug', message, fields);
  }

  info(message: string, fields: LogFields = {}): void {
    this.push('info', message, fields);
  }

  warn(message: string, fields: LogFields = {}): void {
    this.push('warn', message, fields);
  }

  error(message: string, fields: LogFields = {}): void {
    this.push('error', message, fields);
  }

  child(fields: LogFields): Logger {
    const child = new MemoryLogger({ ...this.base, ...fields });
    // Share the record list so a child's lines are visible on the parent.
    (child as { records: LogRecord[] }).records = this.records;
    return child;
  }

  private push(level: LogLevel, message: string, fields: LogFields): void {
    this.records.push({ level, message, fields: { ...this.base, ...fields } });
  }
}

import { type LogFields, type LogLevel, type Logger } from '@pravah/kernel';

/** Where finished log lines go: the console in the edge runtime, a recorder in tests. */
export interface LogSink {
  write(level: LogLevel, line: string): void;
}

/** Warnings and errors go to stderr so the Supabase log explorer flags them; the rest to stdout. */
export const consoleSink: LogSink = {
  write(level, line) {
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  },
};

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;

const LEVEL_ORDER: Readonly<Record<LogLevel, number>> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export interface JsonLoggerOptions {
  readonly sink?: LogSink;
  readonly minLevel?: LogLevel;
  readonly base?: LogFields;
  readonly now?: () => Date;
}

/** Errors and bigints are not JSON-serialisable; keep what helps debugging. */
function serialise(value: unknown): unknown {
  if (value instanceof Error) return { name: value.name, message: value.message };
  if (typeof value === 'bigint') return value.toString();
  return value;
}

/**
 * One JSON object per line, so the function logs can be filtered by `fn`, `correlationId`, `job`,
 * `eventId` or `handler`. `child` binds fields (the request's correlation id, the event being
 * handled) to every later line.
 */
export class JsonLogger implements Logger {
  private readonly sink: LogSink;
  private readonly minLevel: LogLevel;
  private readonly base: LogFields;
  private readonly now: () => Date;

  constructor(options: JsonLoggerOptions = {}) {
    this.sink = options.sink ?? consoleSink;
    this.minLevel = options.minLevel ?? 'info';
    this.base = options.base ?? {};
    this.now = options.now ?? (() => new Date());
  }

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
    return new JsonLogger({
      sink: this.sink,
      minLevel: this.minLevel,
      base: { ...this.base, ...fields },
      now: this.now,
    });
  }

  private log(level: LogLevel, message: string, fields: LogFields = {}): void {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[this.minLevel]) return;
    const record: Record<string, unknown> = { level, time: this.now().toISOString(), message };
    for (const [key, value] of Object.entries({ ...this.base, ...fields })) {
      // Modules log fields such as `message` (an error's text); keep the line's own keys intact.
      record[RESERVED_KEYS.has(key) ? `field_${key}` : key] = serialise(value);
    }
    this.sink.write(level, JSON.stringify(record));
  }
}

const RESERVED_KEYS: ReadonlySet<string> = new Set(['level', 'time', 'message']);

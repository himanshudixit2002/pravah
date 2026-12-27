import { type LogFields, type LogLevel, type Logger } from '@pravah/kernel';

/** Where finished log lines go; `console` in production, a recorder in tests. */
export interface LogSink {
  write(level: LogLevel, line: string): void;
}

export const consoleSink: LogSink = {
  write(level, line) {
    // Warnings and errors go to stderr; info and debug lines go straight to stdout.
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else process.stdout.write(`${line}\n`);
  },
};

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface ConsoleLoggerOptions {
  readonly sink?: LogSink;
  readonly minLevel?: LogLevel;
  readonly base?: LogFields;
  readonly now?: () => Date;
}

/** Keys every log line sets itself; fields with these names must not overwrite them. */
export const RESERVED_LOG_KEYS = ['time', 'level', 'message'] as const;

/**
 * Renames fields that collide with a line's own keys to `field_<key>` (`message` → `field_message`),
 * so a module logging a `message` field neither loses it nor replaces the log message.
 */
export function withoutReservedKeys(
  fields: LogFields,
  reserved: readonly string[] = RESERVED_LOG_KEYS,
): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    safe[reserved.includes(key) ? `field_${key}` : key] = value;
  }
  return safe;
}

/** Errors are not JSON-serialisable; keep what helps debugging. */
function serialiseValue(value: unknown): unknown {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  if (typeof value === 'bigint') return value.toString();
  return value;
}

/**
 * Structured JSON lines (one object per line) so Vercel and any log drain can index fields such
 * as `correlationId`, `organizationId` and `actorId` that `buildActorContext` attaches.
 */
export class ConsoleLogger implements Logger {
  private readonly sink: LogSink;
  private readonly minLevel: LogLevel;
  private readonly base: LogFields;
  private readonly now: () => Date;

  constructor(options: ConsoleLoggerOptions = {}) {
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
    return new ConsoleLogger({
      sink: this.sink,
      minLevel: this.minLevel,
      base: { ...this.base, ...fields },
      now: this.now,
    });
  }

  private log(level: LogLevel, message: string, fields: LogFields = {}): void {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[this.minLevel]) return;
    const merged: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(withoutReservedKeys({ ...this.base, ...fields }))) {
      merged[key] = serialiseValue(value);
    }
    const line = JSON.stringify({ ...merged, time: this.now().toISOString(), level, message });
    this.sink.write(level, line);
  }
}

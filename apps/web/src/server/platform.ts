import 'server-only';
import {
  CryptoIdGenerator,
  CryptoRandomnessSource,
  systemClock,
  type Clock,
  type IdGenerator,
  type Logger,
  type RandomnessSource,
} from '@pravah/kernel';
import { env } from '@/env';
import {
  type ErrorReporter,
  noopErrorReporter,
  ReportingLogger,
} from './observability/error-reporter';
import { ConsoleLogger } from './observability/logger';
import { parseSentryDsn, SentryErrorReporter } from './observability/sentry';

/**
 * Process-wide adapters with no per-request state: the clock, id and randomness sources, the
 * structured logger and the error reporter. Created once per server instance.
 */
export interface Platform {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly random: RandomnessSource;
  readonly logger: Logger;
  readonly errors: ErrorReporter;
}

function createErrorReporter(logger: Logger): ErrorReporter {
  const dsn = env.SENTRY_DSN ? parseSentryDsn(env.SENTRY_DSN) : null;
  if (!dsn) return noopErrorReporter;
  return new SentryErrorReporter({
    dsn,
    environment: env.APP_ENV,
    fetch: (url, init) => fetch(url, init),
    onTransportError: (detail) => logger.warn('sentry rejected an error report', detail),
  });
}

function createPlatform(): Platform {
  const structured = new ConsoleLogger({
    base: { app: 'web', env: env.APP_ENV },
    minLevel: env.APP_ENV === 'production' ? 'info' : 'debug',
  });
  const errors = createErrorReporter(structured);
  return {
    clock: systemClock,
    ids: new CryptoIdGenerator(),
    random: new CryptoRandomnessSource(),
    logger: new ReportingLogger(structured, errors),
    errors,
  };
}

let platform: Platform | undefined;

export function getPlatform(): Platform {
  platform ??= createPlatform();
  return platform;
}

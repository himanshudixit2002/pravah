import {
  CryptoIdGenerator,
  CryptoRandomnessSource,
  systemClock,
  type Clock,
  type IdGenerator,
  type Logger,
  type RandomnessSource,
} from '@pravah/kernel';
import { type BaseEnv } from './env';
import { JsonLogger, type LogSink } from './logger';

/** Process-wide adapters with no per-request state, mirroring the web app's `Platform`. */
export interface Platform {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly random: RandomnessSource;
  readonly logger: Logger;
}

export function createPlatform(
  functionName: string,
  env: Pick<BaseEnv, 'APP_ENV' | 'LOG_LEVEL'>,
  sink?: LogSink,
): Platform {
  return {
    clock: systemClock,
    ids: new CryptoIdGenerator(),
    random: new CryptoRandomnessSource(),
    logger: new JsonLogger({
      base: { fn: functionName, env: env.APP_ENV },
      minLevel: env.LOG_LEVEL,
      ...(sink ? { sink } : {}),
    }),
  };
}

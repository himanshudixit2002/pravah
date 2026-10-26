import { CryptoIdGenerator, type IdGenerator, type Logger } from '@pravah/kernel';
import { type z } from 'zod';
import { parseEnv, type InvalidEnvironmentError } from './env';
import { FunctionErrors } from './errors';
import { correlationIdFor, errorResponse } from './http';
import { JsonLogger, type LogSink } from './logger';

export type RequestHandler = (request: Request) => Response | Promise<Response>;

/** The part of the Deno namespace the entry points use. */
export interface DenoRuntime {
  readonly env: { toObject(): Record<string, string> };
  serve(handler: RequestHandler): unknown;
}

/** The Supabase edge runtime's `Deno` global. */
export function denoRuntime(): DenoRuntime {
  const deno = (globalThis as { Deno?: DenoRuntime }).Deno;
  if (deno === undefined) {
    throw new Error('Edge Function entry points run in the Supabase edge runtime (Deno)');
  }
  return deno;
}

/**
 * Served instead of the function when its environment is invalid: every request answers 500
 * `FUNCTION_MISCONFIGURED`, and the names of the bad variables (never their values) are logged once
 * at boot, where operators look.
 */
export function misconfiguredHandler(
  error: InvalidEnvironmentError,
  logger: Logger,
  ids: IdGenerator,
): RequestHandler {
  logger.error('function environment is invalid', { problems: error.problems });
  return (request) => errorResponse(FunctionErrors.Misconfigured(), correlationIdFor(request, ids));
}

export interface ServeOptions {
  readonly deno?: DenoRuntime;
  /** Where the misconfiguration line goes; the console by default. */
  readonly sink?: LogSink;
}

/**
 * The shape of every `<function>/main.ts`: validate the environment with the function's schema, then
 * serve the handler `build` composes from it (or the misconfigured handler).
 */
export function serveFunction<S extends z.ZodType>(
  name: string,
  schema: S,
  build: (env: z.output<S>) => RequestHandler,
  options: ServeOptions = {},
): void {
  const deno = options.deno ?? denoRuntime();
  const env = parseEnv(schema, deno.env.toObject());
  if (env.ok) {
    deno.serve(build(env.value));
    return;
  }
  const logger = new JsonLogger({
    base: { fn: name },
    ...(options.sink ? { sink: options.sink } : {}),
  });
  deno.serve(misconfiguredHandler(env.error, logger, new CryptoIdGenerator()));
}

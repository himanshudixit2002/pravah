import { type Instrumentation } from 'next';

/**
 * Server errors from rendering, Route Handlers, Server Actions and the proxy go to the structured
 * logger, whose `error` level forwards to the error reporter: Sentry when `SENTRY_DSN` is set, a
 * no-op otherwise (see `src/server/platform.ts`). Loaded lazily so the hook adds no startup cost,
 * and only in the Node.js runtime (the app has no Edge routes; the platform uses Node APIs).
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { getPlatform } = await import('./server/platform');
    const digest =
      typeof error === 'object' && error !== null && 'digest' in error
        ? String(error.digest)
        : undefined;
    getPlatform().logger.error('request failed', {
      error: error instanceof Error ? error : new Error(String(error)),
      digest,
      route: context.routePath,
      routeType: context.routeType,
      method: request.method,
      path: request.path,
    });
  }
};

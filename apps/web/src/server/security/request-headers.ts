/** Request headers the proxy adds for the render that follows (never trusted from the client). */
export const NONCE_HEADER = 'x-nonce';
export const CORRELATION_ID_HEADER = 'x-correlation-id';

const CORRELATION_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Keeps an upstream correlation id (load balancer, mobile app) when it looks like an id, so logs
 * can be joined end to end; anything else is replaced to keep log lines clean.
 */
export function acceptCorrelationId(
  candidate: string | null | undefined,
  fresh: () => string,
): string {
  return candidate && CORRELATION_ID_PATTERN.test(candidate) ? candidate : fresh();
}

/**
 * Retry keys for mutations the sales module makes idempotent (issue, payments, credit notes, POS
 * checkout). A key is created once per user intent and reused when the same request is retried,
 * so a double click or a flaky network never issues or charges twice. `crypto.randomUUID` is the
 * platform's CSPRNG (never `Math.random`).
 */
export function newIdempotencyKey(scope: string): string {
  return `${scope}-${globalThis.crypto.randomUUID()}`;
}

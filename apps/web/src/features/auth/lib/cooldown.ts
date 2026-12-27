/**
 * Codes can be re-sent after this many seconds. Supabase rate-limits sends on its side too
 * (`max_frequency`); the cooldown keeps people from hitting that wall and explains the wait.
 */
export const RESEND_COOLDOWN_SECONDS = 30;

/** Whole seconds left before another code may be sent (0 when it may be sent now). */
export function cooldownRemaining(
  sentAtMs: number,
  nowMs: number,
  seconds: number = RESEND_COOLDOWN_SECONDS,
): number {
  const elapsedMs = Math.max(0, nowMs - sentAtMs);
  return Math.max(0, seconds - Math.floor(elapsedMs / 1000));
}

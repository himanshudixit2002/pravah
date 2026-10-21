export type LiveDrawPhase = 'idle' | 'countdown' | 'shuffle' | 'reveal';

export interface LiveDrawStep {
  /** Milliseconds after start when this step begins. */
  readonly at: number;
  readonly phase: LiveDrawPhase;
  /** Countdown number for countdown steps. */
  readonly value?: number;
}

export interface LiveDrawScheduleOptions {
  readonly countdownFrom?: number;
  readonly countdownStepMs?: number;
  readonly shuffleDurationMs?: number;
}

/** The timeline of a reveal: "3, 2, 1", a shuffle of names, then the winner. */
export function buildRevealSchedule(options: LiveDrawScheduleOptions = {}): LiveDrawStep[] {
  const { countdownFrom = 3, countdownStepMs = 900, shuffleDurationMs = 1600 } = options;
  const steps: LiveDrawStep[] = [];
  let at = 0;
  for (let n = countdownFrom; n >= 1; n -= 1) {
    steps.push({ at, phase: 'countdown', value: n });
    at += countdownStepMs;
  }
  if (shuffleDurationMs > 0) {
    steps.push({ at, phase: 'shuffle' });
    at += shuffleDurationMs;
  }
  steps.push({ at, phase: 'reveal' });
  return steps;
}

/** Which candidate to show on shuffle tick `tick`; never the winner, so the reveal still lands. */
export function shuffleCandidate(
  candidates: readonly string[],
  winner: string,
  tick: number,
): string {
  const pool = candidates.filter((c) => c !== winner);
  if (pool.length === 0) return winner;
  return pool[tick % pool.length] ?? winner;
}

/** Shuffle tick interval that speeds up towards the reveal, in ms. */
export function shuffleIntervalMs(elapsedFraction: number): number {
  const eased = Math.min(1, Math.max(0, elapsedFraction));
  return Math.round(60 + eased * eased * 220);
}

import { type DrawStatus } from './draw-status';

export type DrawPhase =
  'preparing' | 'open' | 'entries_closed' | 'live' | 'completed' | 'cancelled';

export interface DrawCountdown {
  readonly phase: DrawPhase;
  /** Whole seconds until the draw, 0 once due. */
  readonly secondsToDraw: number;
  readonly secondsToEntriesClose: number;
}

/** What the public countdown page shows; no secret ever goes into it. */
export function countdownOf(
  status: DrawStatus,
  scheduledAt: Date,
  entriesCloseAt: Date,
  now: Date,
): DrawCountdown {
  const toDraw = Math.max(0, Math.ceil((scheduledAt.getTime() - now.getTime()) / 1000));
  const toClose = Math.max(0, Math.ceil((entriesCloseAt.getTime() - now.getTime()) / 1000));
  const phase: DrawPhase =
    status === 'draft'
      ? 'preparing'
      : status === 'scheduled'
        ? toClose > 0
          ? 'open'
          : 'entries_closed'
        : status === 'committed'
          ? 'entries_closed'
          : status === 'running'
            ? 'live'
            : status;
  return { phase, secondsToDraw: toDraw, secondsToEntriesClose: toClose };
}

export interface RevealWinner {
  readonly rank: number;
  readonly tierNo: number;
  readonly tierName: string;
  readonly prizeName: string;
  readonly maskedName: string;
}

export interface RevealStep extends RevealWinner {
  readonly step: number;
}

/**
 * The order of the animated reveal: lowest tier first, top prize last; inside a tier by rank.
 * Alternates are never revealed (they are not winners unless promoted).
 */
export function revealSequence(winners: readonly RevealWinner[]): RevealStep[] {
  return [...winners]
    .sort((a, b) => b.tierNo - a.tierNo || a.rank - b.rank)
    .map((w, i) => ({ ...w, step: i + 1 }));
}

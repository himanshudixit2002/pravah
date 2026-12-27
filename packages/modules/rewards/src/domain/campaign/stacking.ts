import { describe, type Description } from '../rules/types';
import { type StackingMode } from '../types';

export interface StackingCandidate {
  readonly campaignId: string;
  readonly stacking: StackingMode;
  readonly priority: number;
}

/** Priority descending, then campaign id: deterministic whatever order the campaigns were loaded in. */
export function orderCandidates<T extends StackingCandidate>(candidates: readonly T[]): T[] {
  return [...candidates].sort((a, b) =>
    a.priority !== b.priority
      ? b.priority - a.priority
      : a.campaignId < b.campaignId
        ? -1
        : a.campaignId > b.campaignId
          ? 1
          : 0,
  );
}

export interface StackingVerdict {
  readonly allowed: boolean;
  readonly reason: Description;
}

/**
 * Whether `candidate` may join the campaigns already selected for the same purchase:
 * - `exclusive` wins alone: it is taken only when nothing is selected yet, and blocks everything after;
 * - `priority` campaigns compete: only the highest-priority one applies, alongside `allow` campaigns;
 * - `allow` combines with anything that is not exclusive.
 */
export function stackingVerdict(
  selected: readonly StackingCandidate[],
  candidate: StackingCandidate,
): StackingVerdict {
  if (selected.some((s) => s.stacking === 'exclusive')) {
    return {
      allowed: false,
      reason: describe('stacking.exclusive_selected', 'An exclusive offer already applies'),
    };
  }
  if (candidate.stacking === 'exclusive' && selected.length > 0) {
    return {
      allowed: false,
      reason: describe('stacking.exclusive_conflict', 'This offer cannot be combined with others'),
    };
  }
  if (candidate.stacking === 'priority' && selected.some((s) => s.stacking === 'priority')) {
    return {
      allowed: false,
      reason: describe('stacking.priority_taken', 'A higher-priority offer already applies'),
    };
  }
  return { allowed: true, reason: describe('stacking.allowed', 'Combines with the other offers') };
}

export interface StackingResolution<T extends StackingCandidate> {
  readonly selected: readonly T[];
  readonly skipped: readonly { readonly candidate: T; readonly reason: Description }[];
}

/** Resolves stacking over matching campaigns in priority order (no caps: see the grant loop for those). */
export function resolveStacking<T extends StackingCandidate>(candidates: readonly T[]): StackingResolution<T> {
  const selected: T[] = [];
  const skipped: { candidate: T; reason: Description }[] = [];
  for (const candidate of orderCandidates(candidates)) {
    const verdict = stackingVerdict(selected, candidate);
    if (verdict.allowed) selected.push(candidate);
    else skipped.push({ candidate, reason: verdict.reason });
  }
  return { selected, skipped };
}

import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { toHex } from '../crypto/sha256';
import { EngagementErrors } from '../errors';
import { DigestRandomness } from './digest-randomness';
import {
  DRAW_ALGORITHM_VERSION,
  ENTROPY_MAX_LENGTH,
  MAX_DRAW_TICKETS,
  canonicalOrder,
  drawDigestBytes,
  entryListHash,
  entryProblem,
  isSeedHex,
  type DrawAlgorithmVersion,
  type DrawTicketEntry,
} from './fairness';

/** How many winners and alternates one prize tier takes. Tier 1 is the top prize. */
export interface DrawTierSpec {
  readonly tierNo: number;
  readonly winnerCount: number;
  readonly alternateCount: number;
}

export interface RunDrawInput {
  readonly entries: readonly DrawTicketEntry[];
  readonly serverSeed: string;
  readonly entropy: string;
  readonly tiers: readonly DrawTierSpec[];
  /** Skip entries of a participant who already holds a position. */
  readonly onePrizePerParticipant: boolean;
}

/** One ranked position: winners first (by tier), then alternates (by tier). */
export interface DrawPick {
  readonly rank: number;
  readonly entryId: string;
  readonly participantKey: string;
  readonly tierNo: number;
  readonly isAlternate: boolean;
}

export interface UnfilledPositions {
  readonly tierNo: number;
  readonly winners: number;
  readonly alternates: number;
}

export interface DrawOutcome {
  readonly algorithmVersion: DrawAlgorithmVersion;
  readonly entryListHash: string;
  readonly digest: string;
  readonly results: readonly DrawPick[];
  /** Positions left empty because the eligible entries ran out. */
  readonly unfilled: readonly UnfilledPositions[];
}

interface Position {
  readonly tierNo: number;
  readonly isAlternate: boolean;
}

/** Validates a tier list: unique positive tier numbers, at least one winner per tier. */
export function tierSpecProblem(tiers: readonly DrawTierSpec[]): string | null {
  if (tiers.length === 0) return 'at least one tier is required';
  const seen = new Set<number>();
  for (const t of tiers) {
    if (!Number.isInteger(t.tierNo) || t.tierNo < 1) return 'tier numbers start at 1';
    if (seen.has(t.tierNo)) return `tier ${t.tierNo} appears twice`;
    seen.add(t.tierNo);
    if (!Number.isInteger(t.winnerCount) || t.winnerCount < 1 || t.winnerCount > 10_000) {
      return `tier ${t.tierNo} needs 1 to 10000 winners`;
    }
    if (!Number.isInteger(t.alternateCount) || t.alternateCount < 0 || t.alternateCount > 10_000) {
      return `tier ${t.tierNo} takes 0 to 10000 alternates`;
    }
  }
  return null;
}

/** Winners of every tier in tier order, then the alternates of every tier in tier order. */
export function positionsOf(tiers: readonly DrawTierSpec[]): Position[] {
  const ordered = [...tiers].sort((a, b) => a.tierNo - b.tierNo);
  const winners = ordered.flatMap((t) =>
    Array.from({ length: t.winnerCount }, () => ({ tierNo: t.tierNo, isAlternate: false })),
  );
  const alternates = ordered.flatMap((t) =>
    Array.from({ length: t.alternateCount }, () => ({ tierNo: t.tierNo, isAlternate: true })),
  );
  return [...winners, ...alternates];
}

function invalid(reason: string): Result<never, DomainError> {
  return err(EngagementErrors.DrawProofInvalid({ reason }));
}

function validate(input: RunDrawInput): DomainError | null {
  if (!isSeedHex(input.serverSeed)) return EngagementErrors.DrawProofInvalid({ reason: 'seed' });
  if (input.entropy.length === 0 || input.entropy.length > ENTROPY_MAX_LENGTH) {
    return EngagementErrors.DrawProofInvalid({ reason: 'entropy length' });
  }
  const tierProblem = tierSpecProblem(input.tiers);
  if (tierProblem) return EngagementErrors.DrawTiersInvalid({ reason: tierProblem });
  const ids = new Set<string>();
  for (const entry of input.entries) {
    const problem = entryProblem(entry);
    if (problem)
      return EngagementErrors.DrawProofInvalid({ reason: problem, entryId: entry.entryId });
    if (ids.has(entry.entryId)) {
      return EngagementErrors.DrawProofInvalid({
        reason: 'duplicate entry',
        entryId: entry.entryId,
      });
    }
    ids.add(entry.entryId);
  }
  return null;
}

/** Index of the entry owning `ticket`, given exclusive cumulative weights (binary search). */
function entryIndexOf(cumulative: Int32Array, ticket: number): number {
  let lo = 0;
  let hi = cumulative.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((cumulative[mid] ?? 0) > ticket) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/**
 * Runs a draw (algorithm `pravah-draw-v1`, ADR-0110). Pure and deterministic: the same entries, seed,
 * entropy and tiers always give the same ranked results, whatever order the entries arrive in.
 *
 * Each entry contributes `weight` consecutive tickets in canonical order. A forward Fisher–Yates
 * (Durstenfeld) shuffle over the tickets, driven by `DigestRandomness(digest)`, deals them one at a
 * time: for `i = 0, 1, ...` swap ticket `i` with ticket `i + int(T - i)` and take ticket `i`. A ticket
 * whose entry (or, with `onePrizePerParticipant`, whose participant) already holds a position is
 * skipped. Dealing stops when every position is filled or the tickets run out.
 */
export function runDraw(input: RunDrawInput): Result<DrawOutcome, DomainError> {
  const problem = validate(input);
  if (problem) return err(problem);
  const entries = canonicalOrder(input.entries);
  const total = entries.reduce((sum, e) => sum + e.weight, 0);
  if (total > MAX_DRAW_TICKETS) return invalid(`more than ${MAX_DRAW_TICKETS} tickets`);
  const listHash = entryListHash(entries);
  const digestBytes = drawDigestBytes(input.serverSeed, input.entropy, listHash);
  const positions = positionsOf(input.tiers);
  const picks = deal(entries, total, digestBytes, positions.length, input.onePrizePerParticipant);
  const results = picks.map((entry, index) => {
    const position = positions[index] ?? { tierNo: 0, isAlternate: true };
    return {
      rank: index + 1,
      entryId: entry.entryId,
      participantKey: entry.participantKey,
      tierNo: position.tierNo,
      isAlternate: position.isAlternate,
    };
  });
  return ok({
    algorithmVersion: DRAW_ALGORITHM_VERSION,
    entryListHash: listHash,
    digest: toHex(digestBytes),
    results,
    unfilled: unfilledOf(positions.slice(picks.length)),
  });
}

function deal(
  entries: readonly DrawTicketEntry[],
  total: number,
  digest: Uint8Array,
  needed: number,
  onePerParticipant: boolean,
): DrawTicketEntry[] {
  const cumulative = new Int32Array(entries.length);
  let running = 0;
  entries.forEach((e, i) => {
    running += e.weight;
    cumulative[i] = running;
  });
  const tickets = new Int32Array(total);
  for (let i = 0; i < total; i++) tickets[i] = i;
  const random = new DigestRandomness(digest);
  const picks: DrawTicketEntry[] = [];
  const pickedEntries = new Set<string>();
  const pickedParticipants = new Set<string>();
  for (let i = 0; i < total && picks.length < needed; i++) {
    const j = i + random.int(total - i);
    const ticket = tickets[j] ?? 0;
    tickets[j] = tickets[i] ?? 0;
    tickets[i] = ticket;
    const entry = entries[entryIndexOf(cumulative, ticket)];
    if (!entry || pickedEntries.has(entry.entryId)) continue;
    if (onePerParticipant && pickedParticipants.has(entry.participantKey)) continue;
    picks.push(entry);
    pickedEntries.add(entry.entryId);
    pickedParticipants.add(entry.participantKey);
  }
  return picks;
}

function unfilledOf(remaining: readonly Position[]): UnfilledPositions[] {
  const byTier = new Map<number, { winners: number; alternates: number }>();
  for (const p of remaining) {
    const slot = byTier.get(p.tierNo) ?? { winners: 0, alternates: 0 };
    if (p.isAlternate) slot.alternates += 1;
    else slot.winners += 1;
    byTier.set(p.tierNo, slot);
  }
  return [...byTier.entries()]
    .sort(([a], [b]) => a - b)
    .map(([tierNo, slot]) => ({ tierNo, ...slot }));
}

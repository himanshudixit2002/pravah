import { hexEquals } from '../crypto/sha256';
import {
  drawDigest,
  entryListHash,
  entryProblem,
  isSeedHex,
  seedCommitment,
  type DrawTicketEntry,
} from './fairness';
import { runDraw, type DrawPick, type DrawTierSpec } from './run-draw';

/** An entry that was committed but removed at draw time (its source invoice was voided). */
export interface ExcludedEntry extends DrawTicketEntry {
  readonly reason: string;
}

/**
 * Everything anyone needs to recompute a draw. Published when the draw completes (`draw_proofs`), with
 * the seed revealed. Contains no customer ids: entries carry per-draw participant keys.
 */
export interface DrawProof {
  readonly algorithmVersion: string;
  readonly drawId: string;
  readonly seedCommitmentHash: string;
  readonly serverSeed: string;
  readonly entropy: string;
  /** Hash of every committed entry (participants plus later exclusions), published at commit time. */
  readonly committedEntryListHash: string;
  /** Hash of the entries that took part; this is the one mixed into the digest. */
  readonly entryListHash: string;
  readonly digest: string;
  readonly onePrizePerParticipant: boolean;
  readonly tiers: readonly DrawTierSpec[];
  readonly entries: readonly DrawTicketEntry[];
  readonly excluded: readonly ExcludedEntry[];
  readonly results: readonly DrawPick[];
}

export interface DrawProofChecks {
  readonly wellFormed: boolean;
  readonly seedCommitment: boolean;
  readonly committedEntryList: boolean;
  readonly entryList: boolean;
  readonly digest: boolean;
  readonly results: boolean;
  /** Matches the commitments published before the draw, when the caller supplied them. */
  readonly publishedCommitments: boolean;
}

export interface DrawVerification {
  readonly valid: boolean;
  readonly checks: DrawProofChecks;
}

/** The commitments the public record held before the draw ran (from `draws`, not from the proof). */
export interface PublishedCommitments {
  readonly seedCommitmentHash?: string | null | undefined;
  readonly committedEntryListHash?: string | null | undefined;
}

function sameResults(a: readonly DrawPick[], b: readonly DrawPick[]): boolean {
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i];
      return (
        y?.rank === x.rank &&
        x.entryId === y.entryId &&
        x.participantKey === y.participantKey &&
        x.tierNo === y.tierNo &&
        x.isAlternate === y.isAlternate
      );
    })
  );
}

function wellFormed(proof: DrawProof): boolean {
  if (!isSeedHex(proof.serverSeed)) return false;
  const all = [...proof.entries, ...proof.excluded];
  if (all.some((e) => entryProblem(e) !== null)) return false;
  return new Set(all.map((e) => e.entryId)).size === all.length;
}

/**
 * Recomputes every hash and the ranked results of a proof. Every input is bound by a check: the seed by
 * its commitment, the entries by the two list hashes, the entropy by the digest, the results by
 * recomputation, so changing any published value makes verification fail.
 */
export function verifyDrawDetailed(
  proof: DrawProof,
  published: PublishedCommitments = {},
): DrawVerification {
  const failed: DrawProofChecks = {
    wellFormed: false,
    seedCommitment: false,
    committedEntryList: false,
    entryList: false,
    digest: false,
    results: false,
    publishedCommitments: false,
  };
  if (!wellFormed(proof)) return { valid: false, checks: failed };
  const listHash = entryListHash(proof.entries);
  const committedHash = entryListHash([...proof.entries, ...proof.excluded]);
  const recomputed = runDraw({
    entries: proof.entries,
    serverSeed: proof.serverSeed,
    entropy: proof.entropy,
    tiers: proof.tiers,
    onePrizePerParticipant: proof.onePrizePerParticipant,
  });
  const checks: DrawProofChecks = {
    wellFormed: true,
    seedCommitment: hexEquals(seedCommitment(proof.serverSeed), proof.seedCommitmentHash),
    committedEntryList: hexEquals(committedHash, proof.committedEntryListHash),
    entryList: hexEquals(listHash, proof.entryListHash),
    digest: hexEquals(drawDigest(proof.serverSeed, proof.entropy, listHash), proof.digest),
    results:
      recomputed.ok &&
      recomputed.value.algorithmVersion === proof.algorithmVersion &&
      sameResults(recomputed.value.results, proof.results),
    publishedCommitments:
      (published.seedCommitmentHash == null ||
        published.seedCommitmentHash === proof.seedCommitmentHash) &&
      (published.committedEntryListHash == null ||
        published.committedEntryListHash === proof.committedEntryListHash),
  };
  return { valid: Object.values(checks).every(Boolean), checks };
}

/** `true` when the proof is internally consistent (and matches the published commitments, if given). */
export function verifyDraw(proof: DrawProof, published: PublishedCommitments = {}): boolean {
  return verifyDrawDetailed(proof, published).valid;
}

export interface BuildProofInput {
  readonly drawId: string;
  readonly serverSeed: string;
  readonly entropy: string;
  readonly tiers: readonly DrawTierSpec[];
  readonly onePrizePerParticipant: boolean;
  readonly entries: readonly DrawTicketEntry[];
  readonly excluded: readonly ExcludedEntry[];
  readonly entryListHash: string;
  readonly digest: string;
  readonly results: readonly DrawPick[];
  readonly algorithmVersion: string;
}

/** Assembles a proof from a finished run; commitments are recomputed, never copied from input. */
export function buildDrawProof(input: BuildProofInput): DrawProof {
  return {
    algorithmVersion: input.algorithmVersion,
    drawId: input.drawId,
    seedCommitmentHash: seedCommitment(input.serverSeed),
    serverSeed: input.serverSeed,
    entropy: input.entropy,
    committedEntryListHash: entryListHash([...input.entries, ...input.excluded]),
    entryListHash: input.entryListHash,
    digest: input.digest,
    onePrizePerParticipant: input.onePrizePerParticipant,
    tiers: [...input.tiers].sort((a, b) => a.tierNo - b.tierNo),
    entries: [...input.entries].sort((a, b) => (a.entryId < b.entryId ? -1 : 1)),
    excluded: [...input.excluded].sort((a, b) => (a.entryId < b.entryId ? -1 : 1)),
    results: input.results,
  };
}

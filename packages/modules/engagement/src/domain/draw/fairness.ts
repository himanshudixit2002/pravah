import { fromHex, hmacSha256, sha256, sha256Hex, toHex, utf8 } from '../crypto/sha256';

/**
 * The draw fairness protocol, version 1 (ADR-0110). Everything here is pure and deterministic, and
 * Postgres recomputes the same hashes with pgcrypto inside `engagement_commit_draw` and
 * `engagement_run_draw`.
 *
 * - Server seed: 32 random bytes from the `RandomnessSource` port, written as 64 lower-case hex digits.
 * - Seed commitment: `sha256(seed bytes)`, published when the draw is scheduled.
 * - Canonical entry list: one line `<entryId>:<participantKey>:<weight>` per entry, sorted by entry id
 *   (lower-case UUID text, i.e. byte order), joined by `\n`; its SHA-256 is the entry list hash.
 * - Digest: `HMAC-SHA256(key = seed bytes, message = UTF-8(entropy || entryListHash))`.
 */
export const DRAW_ALGORITHM_VERSION = 'pravah-draw-v1' as const;
export type DrawAlgorithmVersion = typeof DRAW_ALGORITHM_VERSION;

export const SEED_BYTES = 32;
export const MAX_ENTRY_WEIGHT = 1000;
/** Tickets are materialised for the shuffle; this bounds memory and the worst-case run time. */
export const MAX_DRAW_TICKETS = 2_000_000;
export const ENTROPY_MAX_LENGTH = 200;

const ENTRY_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PARTICIPANT_KEY_PATTERN = /^[0-9a-f]{16}$/;
const SEED_PATTERN = /^[0-9a-f]{64}$/;
const HASH_PATTERN = /^[0-9a-f]{64}$/;

/** One entry as it takes part in the draw: no customer id, only a per-draw pseudonym. */
export interface DrawTicketEntry {
  readonly entryId: string;
  readonly participantKey: string;
  readonly weight: number;
}

export function isSeedHex(value: string): boolean {
  return SEED_PATTERN.test(value);
}

export function isHashHex(value: string): boolean {
  return HASH_PATTERN.test(value);
}

export function isEntryId(value: string): boolean {
  return ENTRY_ID_PATTERN.test(value);
}

/** A fresh server seed (hex) from secure random bytes. */
export function seedFromBytes(bytes: Uint8Array): string {
  if (bytes.length !== SEED_BYTES) throw new RangeError(`a seed needs ${SEED_BYTES} bytes`);
  return toHex(bytes);
}

/** `sha256(seed bytes)` as hex: the commitment published before the draw. */
export function seedCommitment(seedHex: string): string {
  const bytes = fromHex(seedHex);
  if (bytes?.length !== SEED_BYTES) throw new RangeError('invalid seed');
  return toHex(sha256(bytes));
}

/**
 * A per-draw pseudonym for the customer behind an entry, so the public proof can enforce "one prize
 * per customer" without publishing customer ids. Stable within a draw, unlinkable across draws.
 */
export function participantKey(drawId: string, customerId: string): string {
  return sha256Hex(`${drawId.toLowerCase()}:${customerId.toLowerCase()}`).slice(0, 16);
}

/** Why an entry cannot take part; `null` when it is well formed. */
export function entryProblem(entry: DrawTicketEntry): string | null {
  if (!ENTRY_ID_PATTERN.test(entry.entryId)) return 'entry id must be a lower-case UUID';
  if (!PARTICIPANT_KEY_PATTERN.test(entry.participantKey)) return 'invalid participant key';
  if (!Number.isInteger(entry.weight) || entry.weight < 1 || entry.weight > MAX_ENTRY_WEIGHT) {
    return `weight must be an integer between 1 and ${MAX_ENTRY_WEIGHT}`;
  }
  return null;
}

/** Entries sorted into canonical order (by entry id). */
export function canonicalOrder(entries: readonly DrawTicketEntry[]): DrawTicketEntry[] {
  return [...entries].sort((a, b) => (a.entryId < b.entryId ? -1 : a.entryId > b.entryId ? 1 : 0));
}

/** The canonical text whose SHA-256 is the entry list hash. */
export function canonicalEntryList(entries: readonly DrawTicketEntry[]): string {
  return canonicalOrder(entries)
    .map((e) => `${e.entryId}:${e.participantKey}:${e.weight}`)
    .join('\n');
}

export function entryListHash(entries: readonly DrawTicketEntry[]): string {
  return sha256Hex(canonicalEntryList(entries));
}

/** `HMAC-SHA256(seed, entropy || entryListHash)` as raw bytes. */
export function drawDigestBytes(seedHex: string, entropy: string, listHash: string): Uint8Array {
  const key = fromHex(seedHex);
  if (key?.length !== SEED_BYTES) throw new RangeError('invalid seed');
  return hmacSha256(key, utf8(`${entropy}${listHash}`));
}

export function drawDigest(seedHex: string, entropy: string, listHash: string): string {
  return toHex(drawDigestBytes(seedHex, entropy, listHash));
}

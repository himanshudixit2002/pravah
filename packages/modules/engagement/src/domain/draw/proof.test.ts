import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { toHex } from '../crypto/sha256';
import { participantKey, type DrawTicketEntry } from './fairness';
import { buildDrawProof, verifyDraw, verifyDrawDetailed, type DrawProof } from './proof';
import { runDraw, type DrawTierSpec } from './run-draw';

const entryArb = fc.record({
  entryId: fc.uuid().map((u) => u.toLowerCase()),
  participantKey: fc.stringMatching(/^[0-9a-f]{16}$/),
  weight: fc.integer({ min: 1, max: 3 }),
});
const seedArb = fc.uint8Array({ minLength: 32, maxLength: 32 }).map((b) => toHex(b));

function proofFor(
  entries: readonly DrawTicketEntry[],
  seed: string,
  entropy: string,
  tiers: readonly DrawTierSpec[],
  excludedCount = 0,
): DrawProof {
  const excluded = entries.slice(0, excludedCount).map((e) => ({ ...e, reason: 'invoice_voided' }));
  const participants = entries.slice(excludedCount);
  const outcome = runDraw({
    entries: participants,
    serverSeed: seed,
    entropy,
    tiers,
    onePrizePerParticipant: true,
  });
  if (!outcome.ok) throw new Error(outcome.error.code);
  return buildDrawProof({
    drawId: '11111111-1111-4111-8111-111111111111',
    serverSeed: seed,
    entropy,
    tiers,
    onePrizePerParticipant: true,
    entries: participants,
    excluded,
    entryListHash: outcome.value.entryListHash,
    digest: outcome.value.digest,
    results: outcome.value.results,
    algorithmVersion: outcome.value.algorithmVersion,
  });
}

/** Flips one hex digit so the value is guaranteed to change. */
function flipHex(value: string, at = 0): string {
  const i = at % value.length;
  const c = value[i] === '0' ? '1' : '0';
  return value.slice(0, i) + c + value.slice(i + 1);
}

type Tamper = (p: DrawProof) => DrawProof;

const TAMPERS: readonly (readonly [string, Tamper])[] = [
  ['seed', (p) => ({ ...p, serverSeed: flipHex(p.serverSeed, 7) })],
  ['entropy', (p) => ({ ...p, entropy: `${p.entropy}!` })],
  ['seed commitment', (p) => ({ ...p, seedCommitmentHash: flipHex(p.seedCommitmentHash, 3) })],
  ['entry list hash', (p) => ({ ...p, entryListHash: flipHex(p.entryListHash, 5) })],
  [
    'committed list hash',
    (p) => ({ ...p, committedEntryListHash: flipHex(p.committedEntryListHash, 9) }),
  ],
  ['digest', (p) => ({ ...p, digest: flipHex(p.digest, 11) })],
  [
    'entry weight',
    (p) => ({
      ...p,
      entries: p.entries.map((e, i) => (i === 0 ? { ...e, weight: e.weight + 1 } : e)),
    }),
  ],
  ['dropped entry', (p) => ({ ...p, entries: p.entries.slice(1) })],
  [
    'result entry',
    (p) => ({
      ...p,
      results: p.results.map((r, i) => (i === 0 ? { ...r, entryId: flipHex(r.entryId, 35) } : r)),
    }),
  ],
  [
    'result tier',
    (p) => ({
      ...p,
      results: p.results.map((r, i) => (i === 0 ? { ...r, tierNo: r.tierNo + 1 } : r)),
    }),
  ],
  [
    'alternate flag',
    (p) => ({
      ...p,
      results: p.results.map((r, i) => (i === 0 ? { ...r, isAlternate: !r.isAlternate } : r)),
    }),
  ],
  ['swapped ranks', (p) => ({ ...p, results: [...p.results].reverse() })],
  ['algorithm', (p) => ({ ...p, algorithmVersion: 'pravah-draw-v0' })],
];

describe('verifyDraw (properties)', () => {
  it('a proof built from a run always verifies', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(entryArb, { selector: (e) => e.entryId, minLength: 1, maxLength: 20 }),
        seedArb,
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.integer({ min: 0, max: 3 }),
        (entries, seed, entropy, excluded) => {
          fc.pre(excluded < entries.length);
          const proof = proofFor(
            entries,
            seed,
            entropy,
            [{ tierNo: 1, winnerCount: 1, alternateCount: 1 }],
            excluded,
          );
          expect(verifyDraw(proof)).toBe(true);
          expect(
            verifyDraw(proof, {
              seedCommitmentHash: proof.seedCommitmentHash,
              committedEntryListHash: proof.committedEntryListHash,
            }),
          ).toBe(true);
        },
      ),
    );
  });

  it('any tampered field makes verification fail', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(entryArb, { selector: (e) => e.entryId, minLength: 3, maxLength: 15 }),
        seedArb,
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.constantFrom(...TAMPERS),
        (entries, seed, entropy, [, tamper]) => {
          const proof = proofFor(entries, seed, entropy, [
            { tierNo: 1, winnerCount: 2, alternateCount: 1 },
          ]);
          expect(verifyDraw(tamper(proof))).toBe(false);
        },
      ),
    );
  });
});

describe('verifyDrawDetailed', () => {
  const entries = Array.from({ length: 6 }, (_, i) => {
    const id = `00000000-0000-4000-8000-00000000000${i + 1}`;
    return { entryId: id, participantKey: participantKey('d', id), weight: 1 };
  });
  const seed = 'ab'.repeat(32);
  const tiers = [{ tierNo: 1, winnerCount: 1, alternateCount: 1 }];

  it('reports which check failed', () => {
    const proof = proofFor(entries, seed, '2026-11-15', tiers, 1);
    const tampered = verifyDrawDetailed({ ...proof, entropy: '2026-11-16' });
    expect(tampered.valid).toBe(false);
    expect(tampered.checks).toMatchObject({
      wellFormed: true,
      seedCommitment: true,
      entryList: true,
      committedEntryList: true,
      digest: false,
    });
  });

  it('fails when the proof disagrees with the commitments published before the draw', () => {
    const proof = proofFor(entries, seed, '2026-11-15', tiers);
    const forgedSeed = 'cd'.repeat(32);
    const forged = proofFor(entries, forgedSeed, '2026-11-15', tiers);
    expect(verifyDraw(forged)).toBe(true);
    expect(verifyDraw(forged, { seedCommitmentHash: proof.seedCommitmentHash })).toBe(false);
    expect(verifyDraw(proof, { committedEntryListHash: forged.entryListHash })).toBe(true);
    expect(verifyDraw(proof, { committedEntryListHash: 'f'.repeat(64) })).toBe(false);
  });

  it('rejects malformed proofs (bad seed, duplicate entries)', () => {
    const proof = proofFor(entries, seed, '2026-11-15', tiers);
    expect(verifyDrawDetailed({ ...proof, serverSeed: 'nope' }).checks.wellFormed).toBe(false);
    const again = proof.entries[1];
    expect(again).toBeDefined();
    const duplicate = { ...proof, excluded: again ? [{ ...again, reason: 'x' }] : [] };
    expect(verifyDraw(duplicate)).toBe(false);
  });
});

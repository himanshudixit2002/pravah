import { describe, expect, it } from 'vitest';
import { parseDrawProof, proofFile, shortHash, ticketCount, type DrawProofData } from './draw-proof';

const hash = (digit: string) => digit.repeat(64);
const proof: DrawProofData = {
  algorithmVersion: 'pravah-draw-v1',
  drawId: 'draw-1',
  seedCommitmentHash: hash('a'),
  serverSeed: hash('b'),
  entropy: '2026-10-26',
  committedEntryListHash: hash('c'),
  entryListHash: hash('d'),
  digest: hash('e'),
  onePrizePerParticipant: true,
  tiers: [{ tierNo: 1, winnerCount: 1, alternateCount: 1 }],
  entries: [
    { entryId: '00000000-0000-4000-8000-000000000001', participantKey: '0123456789abcdef', weight: 2 },
    { entryId: '00000000-0000-4000-8000-000000000002', participantKey: 'fedcba9876543210', weight: 1 },
  ],
  excluded: [],
  results: [
    {
      rank: 1,
      entryId: '00000000-0000-4000-8000-000000000002',
      participantKey: 'fedcba9876543210',
      tierNo: 1,
      isAlternate: false,
    },
  ],
};

describe('draw proof parsing', () => {
  it('accepts a well-formed proof as text or as a value', () => {
    expect(parseDrawProof(JSON.stringify(proof))).toEqual({ ok: true, proof });
    expect(parseDrawProof(proof, 'draw-1')).toEqual({ ok: true, proof });
  });

  it('says why a proof cannot be checked', () => {
    expect(parseDrawProof('{oops')).toEqual({ ok: false, reason: 'not-json' });
    expect(parseDrawProof({ ...proof, serverSeed: 'not-hex' })).toEqual({ ok: false, reason: 'wrong-shape' });
    expect(parseDrawProof({ ...proof, entries: [{ ...proof.entries[0], weight: 0 }] })).toEqual({
      ok: false,
      reason: 'wrong-shape',
    });
    expect(parseDrawProof(proof, 'draw-2')).toEqual({ ok: false, reason: 'other-draw' });
  });

  it('offers the verified proof as a named, pretty JSON file', () => {
    const file = proofFile(proof);
    expect(file.name).toBe('pravah-draw-draw-1-proof.json');
    expect(JSON.parse(file.body)).toEqual(proof);
    expect(file.body.endsWith('\n')).toBe(true);
  });

  it('shortens hashes for display and counts tickets by weight', () => {
    expect(shortHash(hash('a'))).toBe('aaaaaaaa…aaaaaaaa');
    expect(shortHash('abc')).toBe('abc');
    expect(ticketCount(proof)).toBe(3);
  });
});

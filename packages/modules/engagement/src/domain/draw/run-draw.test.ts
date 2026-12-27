import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { toHex } from '../crypto/sha256';
import {
  MAX_DRAW_TICKETS,
  canonicalEntryList,
  entryListHash,
  participantKey,
  seedCommitment,
  type DrawTicketEntry,
} from './fairness';
import { positionsOf, runDraw, tierSpecProblem, type DrawTierSpec } from './run-draw';

const SEED = '0f'.repeat(32);
const OTHER_SEED = 'a1'.repeat(32);

const entryArb = fc.record({
  entryId: fc.uuid().map((u) => u.toLowerCase()),
  participantKey: fc.stringMatching(/^[0-9a-f]{16}$/),
  weight: fc.integer({ min: 1, max: 4 }),
});
const entriesArb = (min: number, max: number) =>
  fc.uniqueArray(entryArb, { selector: (e) => e.entryId, minLength: min, maxLength: max });
const seedArb = fc.uint8Array({ minLength: 32, maxLength: 32 }).map((b) => toHex(b));
const entropyArb = fc.string({ minLength: 1, maxLength: 30 });
const tiersArb = fc
  .array(
    fc.record({
      winnerCount: fc.integer({ min: 1, max: 3 }),
      alternateCount: fc.integer({ min: 0, max: 2 }),
    }),
    { minLength: 1, maxLength: 3 },
  )
  .map((tiers) => tiers.map((t, i) => ({ tierNo: i + 1, ...t })));

function entry(n: number, weight = 1, participant?: string): DrawTicketEntry {
  const id = `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
  return { entryId: id, participantKey: participant ?? participantKey('d', id), weight };
}

function must<T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}

describe('runDraw: determinism and structure (properties)', () => {
  it('same inputs give the same results whatever order the entries arrive in', () => {
    fc.assert(
      fc.property(
        entriesArb(1, 25),
        seedArb,
        entropyArb,
        tiersArb,
        fc.boolean(),
        (entries, seed, entropy, tiers, onePer) => {
          const input = {
            entries,
            serverSeed: seed,
            entropy,
            tiers,
            onePrizePerParticipant: onePer,
          };
          const a = must(runDraw(input));
          const b = must(runDraw({ ...input, entries: [...entries].reverse() }));
          expect(b).toEqual(a);
        },
      ),
    );
  });

  it('positions are unique, ranked 1..n, and alternates follow every winner', () => {
    fc.assert(
      fc.property(
        entriesArb(0, 25),
        seedArb,
        entropyArb,
        tiersArb,
        fc.boolean(),
        (entries, seed, entropy, tiers, onePer) => {
          const out = must(
            runDraw({ entries, serverSeed: seed, entropy, tiers, onePrizePerParticipant: onePer }),
          );
          const ids = out.results.map((r) => r.entryId);
          expect(new Set(ids).size).toBe(ids.length);
          if (onePer) {
            const keys = out.results.map((r) => r.participantKey);
            expect(new Set(keys).size).toBe(keys.length);
          }
          expect(out.results.map((r) => r.rank)).toEqual(ids.map((_, i) => i + 1));
          const lastWinner = Math.max(
            0,
            ...out.results.filter((r) => !r.isAlternate).map((r) => r.rank),
          );
          const firstAlternate = Math.min(
            Infinity,
            ...out.results.filter((r) => r.isAlternate).map((r) => r.rank),
          );
          expect(firstAlternate).toBeGreaterThan(lastWinner);
          const distinct = onePer
            ? new Set(entries.map((e) => e.participantKey)).size
            : entries.length;
          const positions = positionsOf(tiers).length;
          expect(out.results).toHaveLength(Math.min(positions, distinct));
          const unfilled = out.unfilled.reduce((s, u) => s + u.winners + u.alternates, 0);
          expect(out.results.length + unfilled).toBe(positions);
        },
      ),
    );
  });

  it('a different seed gives a different ordering', () => {
    fc.assert(
      fc.property(entriesArb(10, 30), seedArb, seedArb, entropyArb, (entries, s1, s2, entropy) => {
        fc.pre(s1 !== s2);
        const tiers = [{ tierNo: 1, winnerCount: entries.length, alternateCount: 0 }];
        const order = (seed: string) =>
          must(
            runDraw({ entries, serverSeed: seed, entropy, tiers, onePrizePerParticipant: false }),
          ).results.map((r) => r.entryId);
        expect(order(s1)).not.toEqual(order(s2));
      }),
    );
  });

  it('a different entropy value gives a different ordering', () => {
    const entries = Array.from({ length: 12 }, (_, i) => entry(i + 1));
    const tiers = [{ tierNo: 1, winnerCount: 12, alternateCount: 0 }];
    const order = (entropy: string) =>
      must(
        runDraw({ entries, serverSeed: SEED, entropy, tiers, onePrizePerParticipant: false }),
      ).results.map((r) => r.entryId);
    expect(order('2026-11-15')).not.toEqual(order('2026-11-16'));
  });
});

describe('runDraw: fairness (statistical, seeded)', () => {
  const chiSquare = (observed: readonly number[], expected: readonly number[]) =>
    observed.reduce((sum, o, i) => sum + (o - (expected[i] ?? 0)) ** 2 / (expected[i] ?? 1), 0);

  it('every entry of equal weight wins about equally often', () => {
    const entries = Array.from({ length: 10 }, (_, i) => entry(i + 1));
    const counts = new Map<string, number>();
    const runs = 4000;
    for (let i = 0; i < runs; i++) {
      const seed = toHex(
        Uint8Array.from({ length: 32 }, (_, k) => (i * 31 + k * 7 + (i >> 8)) & 0xff),
      );
      const winner = must(
        runDraw({
          entries,
          serverSeed: seed,
          entropy: `run-${i}`,
          tiers: [{ tierNo: 1, winnerCount: 1, alternateCount: 0 }],
          onePrizePerParticipant: true,
        }),
      ).results[0];
      if (winner) counts.set(winner.entryId, (counts.get(winner.entryId) ?? 0) + 1);
    }
    const observed = entries.map((e) => counts.get(e.entryId) ?? 0);
    // 9 degrees of freedom: 27.88 is the p = 0.001 critical value.
    expect(
      chiSquare(
        observed,
        observed.map(() => runs / 10),
      ),
    ).toBeLessThan(27.88);
  });

  it('weights scale the chance of winning (1:2:3)', () => {
    const entries = [entry(1, 1), entry(2, 2), entry(3, 3)];
    const counts = [0, 0, 0];
    const runs = 3000;
    for (let i = 0; i < runs; i++) {
      const winner = must(
        runDraw({
          entries,
          serverSeed: SEED,
          entropy: `weighted-${i}`,
          tiers: [{ tierNo: 1, winnerCount: 1, alternateCount: 0 }],
          onePrizePerParticipant: true,
        }),
      ).results[0];
      const index = entries.findIndex((e) => e.entryId === winner?.entryId);
      counts[index] = (counts[index] ?? 0) + 1;
    }
    // 2 degrees of freedom: 13.82 is the p = 0.001 critical value.
    expect(chiSquare(counts, [runs / 6, (2 * runs) / 6, (3 * runs) / 6])).toBeLessThan(13.82);
  });
});

describe('runDraw: rules', () => {
  it('gives each participant at most one position when asked, otherwise one per entry', () => {
    const shared = 'aaaaaaaaaaaaaaaa';
    const entries = [entry(1, 1, shared), entry(2, 1, shared), entry(3, 1, shared)];
    const tiers = [{ tierNo: 1, winnerCount: 3, alternateCount: 0 }];
    const one = must(
      runDraw({ entries, serverSeed: SEED, entropy: 'x', tiers, onePrizePerParticipant: true }),
    );
    expect(one.results).toHaveLength(1);
    expect(one.unfilled).toEqual([{ tierNo: 1, winners: 2, alternates: 0 }]);
    const many = must(
      runDraw({ entries, serverSeed: SEED, entropy: 'x', tiers, onePrizePerParticipant: false }),
    );
    expect(many.results).toHaveLength(3);
  });

  it('assigns winners to tiers in tier order, then alternates in tier order', () => {
    const entries = Array.from({ length: 8 }, (_, i) => entry(i + 1));
    const tiers: DrawTierSpec[] = [
      { tierNo: 2, winnerCount: 2, alternateCount: 1 },
      { tierNo: 1, winnerCount: 1, alternateCount: 1 },
    ];
    const out = must(
      runDraw({ entries, serverSeed: SEED, entropy: 'tiers', tiers, onePrizePerParticipant: true }),
    );
    expect(out.results.map((r) => [r.tierNo, r.isAlternate])).toEqual([
      [1, false],
      [2, false],
      [2, false],
      [1, true],
      [2, true],
    ]);
  });

  it('pins the v1 algorithm with a known answer (hashes are recomputed by pgTAP too)', () => {
    const entries = [entry(1), entry(2, 2), entry(3), entry(4, 3), entry(5)];
    const out = must(
      runDraw({
        entries,
        serverSeed: SEED,
        entropy: '2026-11-15',
        tiers: [{ tierNo: 1, winnerCount: 2, alternateCount: 1 }],
        onePrizePerParticipant: true,
      }),
    );
    // Values cross-checked against Node's crypto and pgcrypto (supabase/tests/engagement.sql).
    expect(participantKey('d', '00000000-0000-4000-8000-000000000001')).toBe('cd4ef8f558fd2dd3');
    expect(canonicalEntryList([entries[0] ?? entry(0)])).toBe(
      '00000000-0000-4000-8000-000000000001:cd4ef8f558fd2dd3:1',
    );
    expect(seedCommitment(SEED)).toBe(
      '9b68d49bb092f71292ad76ab8fb8750d710aae5af70e43b8ec0a901d048c0030',
    );
    expect(out.entryListHash).toBe(
      '29fedf828ac7c650f276cf051a98ef91ba157fd50841d9c02743f49bdb364d9a',
    );
    expect(entryListHash([...entries].reverse())).toBe(out.entryListHash);
    expect(out.digest).toBe('b8807eeb8f2e80a47b4e10cbcf39022dca5e78c0d68195a90d89ff153ca9095c');
    // Regression lock: a change to dealing, tickets or tier assignment breaks this line.
    expect(out.results.map((r) => [r.rank, r.entryId.slice(-1), r.isAlternate])).toEqual([
      [1, '5', false],
      [2, '4', false],
      [3, '2', true],
    ]);
    const again = must(
      runDraw({
        entries,
        serverSeed: OTHER_SEED,
        entropy: '2026-11-15',
        tiers: [{ tierNo: 1, winnerCount: 2, alternateCount: 1 }],
        onePrizePerParticipant: true,
      }),
    );
    expect(again.digest).not.toBe(out.digest);
  });

  it('rejects malformed input instead of drawing', () => {
    const tiers = [{ tierNo: 1, winnerCount: 1, alternateCount: 0 }];
    const base = {
      entries: [entry(1)],
      serverSeed: SEED,
      entropy: 'e',
      tiers,
      onePrizePerParticipant: true,
    };
    const code = (r: ReturnType<typeof runDraw>) => (r.ok ? 'ok' : r.error.code);
    expect(code(runDraw({ ...base, serverSeed: 'xyz' }))).toBe('DRAW_PROOF_INVALID');
    expect(code(runDraw({ ...base, entropy: '' }))).toBe('DRAW_PROOF_INVALID');
    expect(code(runDraw({ ...base, entries: [entry(1), entry(1)] }))).toBe('DRAW_PROOF_INVALID');
    expect(code(runDraw({ ...base, entries: [entry(1, 0)] }))).toBe('DRAW_PROOF_INVALID');
    expect(code(runDraw({ ...base, entries: [{ ...entry(1), entryId: 'NOT-A-UUID' }] }))).toBe(
      'DRAW_PROOF_INVALID',
    );
    expect(code(runDraw({ ...base, tiers: [] }))).toBe('DRAW_TIERS_INVALID');
    const huge = Array.from({ length: Math.ceil(MAX_DRAW_TICKETS / 1000) + 1 }, (_, i) =>
      entry(i + 1, 1000),
    );
    expect(code(runDraw({ ...base, entries: huge }))).toBe('DRAW_PROOF_INVALID');
  });

  it('explains invalid tier lists', () => {
    expect(tierSpecProblem([{ tierNo: 0, winnerCount: 1, alternateCount: 0 }])).toMatch(
      /start at 1/,
    );
    expect(
      tierSpecProblem([
        { tierNo: 1, winnerCount: 1, alternateCount: 0 },
        { tierNo: 1, winnerCount: 1, alternateCount: 0 },
      ]),
    ).toMatch(/twice/);
    expect(tierSpecProblem([{ tierNo: 1, winnerCount: 0, alternateCount: 0 }])).toMatch(/winners/);
    expect(tierSpecProblem([{ tierNo: 1, winnerCount: 1, alternateCount: -1 }])).toMatch(
      /alternates/,
    );
    expect(tierSpecProblem([{ tierNo: 1, winnerCount: 2, alternateCount: 1 }])).toBeNull();
  });
});

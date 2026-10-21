import { describe, expect, it } from 'vitest';
import {
  daysAgo,
  evaluateSegment,
  segmentToSql,
  sqlLiteral,
  validateSegmentConditions,
  type SegmentConditions,
  type SegmentFacts,
} from './segment-dsl';
import { SEGMENT_FIXTURES } from './segment-fixtures';

const facts = (overrides: Partial<SegmentFacts> = {}): SegmentFacts => ({
  lifetimeSpendMinor: 1_250_000n,
  visitCount: 7,
  lastPurchaseDaysAgo: 12,
  firstPurchaseDaysAgo: 400,
  tags: ['vip', 'wholesale'],
  city: 'Pune',
  isB2b: true,
  ...overrides,
});

function valid(raw: unknown): SegmentConditions {
  const r = validateSegmentConditions(raw);
  if (!r.ok) throw new Error(JSON.stringify(r.error.details));
  return r.value;
}

describe('validateSegmentConditions', () => {
  it('accepts the documented shape and normalises strings', () => {
    const c = valid({
      all: [
        { fact: 'lifetime_spend', op: '>=', value: 1000000 },
        { fact: 'city', op: 'in', value: [' Pune ', 'MUMBAI', 'pune'] },
        {
          any: [
            { fact: 'tags', op: 'contains', value: 'VIP' },
            { fact: 'is_b2b', op: '=', value: true },
          ],
        },
      ],
    });
    expect(c).toEqual({
      all: [
        { fact: 'lifetime_spend', op: '>=', value: 1000000 },
        { fact: 'city', op: 'in', value: ['pune', 'mumbai'] },
        {
          any: [
            { fact: 'tags', op: 'contains', value: 'vip' },
            { fact: 'is_b2b', op: '=', value: true },
          ],
        },
      ],
    });
  });

  it('rejects malformed conditions', () => {
    const bad: unknown[] = [
      null,
      [],
      { fact: 'visit_count', op: '>', value: 1 },
      { all: 'x' },
      { all: [{ fact: 'nope', op: '=', value: 1 }] },
      { all: [{ fact: 'visit_count', op: 'contains', value: 1 }] },
      { all: [{ fact: 'visit_count', op: '>', value: 1.5 }] },
      { all: [{ fact: 'visit_count', op: '>', value: -1 }] },
      { all: [{ fact: 'is_b2b', op: '!=', value: true }] },
      { all: [{ fact: 'is_b2b', op: '=', value: 'yes' }] },
      { all: [{ fact: 'city', op: '>', value: 'pune' }] },
      { all: [{ fact: 'city', op: '=', value: '' }] },
      { all: [{ fact: 'city', op: '=', value: 'a\u0000b' }] },
      { all: [{ fact: 'city', op: 'in', value: 'pune' }] },
      { all: [{ fact: 'city', op: 'in', value: [1] }] },
      { all: [{ fact: 'tags', op: '=', value: 'vip' }] },
      { all: [{ fact: 'tags', op: 'contains', value: 1 }] },
      { all: [{ fact: 'tags', op: 'contains_any', value: 'vip' }] },
      {
        all: [
          { all: [{ all: [{ all: [{ all: [{ fact: 'visit_count', op: '>', value: 1 }] }] }] }] },
        ],
      },
      { all: Array.from({ length: 51 }, () => ({ fact: 'visit_count', op: '>', value: 1 })) },
      { all: [1] },
    ];
    for (const raw of bad) {
      const r = validateSegmentConditions(raw);
      expect(!r.ok && r.error.code, JSON.stringify(raw)).toBe('SEGMENT_INVALID_CONDITIONS');
    }
  });
});

describe('evaluateSegment', () => {
  it('evaluates every operator', () => {
    const f = facts();
    const cases: [unknown, boolean][] = [
      [{ all: [] }, true],
      [{ any: [] }, false],
      [{ all: [{ fact: 'lifetime_spend', op: '>=', value: 1250000 }] }, true],
      [{ all: [{ fact: 'lifetime_spend', op: '>', value: 1250000 }] }, false],
      [{ all: [{ fact: 'lifetime_spend', op: '<', value: 1250001 }] }, true],
      [{ all: [{ fact: 'lifetime_spend', op: '<=', value: 1249999 }] }, false],
      [{ all: [{ fact: 'visit_count', op: '=', value: 7 }] }, true],
      [{ all: [{ fact: 'visit_count', op: '!=', value: 7 }] }, false],
      [{ all: [{ fact: 'last_purchase_days_ago', op: '<=', value: 30 }] }, true],
      [{ all: [{ fact: 'first_purchase_days_ago', op: '>', value: 365 }] }, true],
      [{ all: [{ fact: 'tags', op: 'contains', value: 'vip' }] }, true],
      [{ all: [{ fact: 'tags', op: 'not_contains', value: 'vip' }] }, false],
      [{ all: [{ fact: 'tags', op: 'contains_any', value: ['x', 'wholesale'] }] }, true],
      [{ all: [{ fact: 'tags', op: 'contains_any', value: [] }] }, false],
      [{ all: [{ fact: 'city', op: '=', value: 'pune' }] }, true],
      [{ all: [{ fact: 'city', op: '!=', value: 'pune' }] }, false],
      [{ all: [{ fact: 'city', op: 'in', value: ['mumbai', 'pune'] }] }, true],
      [{ all: [{ fact: 'city', op: 'not_in', value: ['mumbai'] }] }, true],
      [{ all: [{ fact: 'city', op: 'in', value: [] }] }, false],
      [{ all: [{ fact: 'city', op: 'not_in', value: [] }] }, true],
      [{ all: [{ fact: 'is_b2b', op: '=', value: true }] }, true],
      [
        {
          any: [
            { fact: 'is_b2b', op: '=', value: false },
            { fact: 'visit_count', op: '>', value: 5 },
          ],
        },
        true,
      ],
      [
        {
          all: [
            { fact: 'is_b2b', op: '=', value: false },
            { fact: 'visit_count', op: '>', value: 5 },
          ],
        },
        false,
      ],
    ];
    for (const [raw, expected] of cases) {
      expect(evaluateSegment(valid(raw), f), JSON.stringify(raw)).toBe(expected);
    }
  });

  it('treats null facts like SQL: every comparison is false', () => {
    const f = facts({ lastPurchaseDaysAgo: null, city: null });
    expect(
      evaluateSegment(valid({ all: [{ fact: 'last_purchase_days_ago', op: '!=', value: 1 }] }), f),
    ).toBe(false);
    expect(
      evaluateSegment(valid({ all: [{ fact: 'last_purchase_days_ago', op: '<', value: 1 }] }), f),
    ).toBe(false);
    expect(evaluateSegment(valid({ all: [{ fact: 'city', op: '!=', value: 'pune' }] }), f)).toBe(
      false,
    );
    expect(evaluateSegment(valid({ all: [{ fact: 'city', op: 'not_in', value: ['x'] }] }), f)).toBe(
      false,
    );
    expect(evaluateSegment(valid({ all: [{ fact: 'city', op: 'not_in', value: [] }] }), f)).toBe(
      false,
    );
  });

  it('agrees with the shared fixtures', () => {
    for (const fixture of SEGMENT_FIXTURES) {
      const conditions = valid(fixture.conditions);
      expect(segmentToSql(conditions), fixture.name).toBe(fixture.sql);
      for (const [factName, expected] of Object.entries(fixture.expected)) {
        const f = SEGMENT_FIXTURES_FACTS[factName];
        if (f === undefined) throw new Error(`unknown fixture facts ${factName}`);
        expect(evaluateSegment(conditions, f), `${fixture.name} / ${factName}`).toBe(expected);
      }
    }
  });
});

/** The three customers the pgTAP file seeds (see supabase/tests/customers.sql) with their facts. */
const SEGMENT_FIXTURES_FACTS: Record<string, SegmentFacts> = {
  ravi: facts({
    lifetimeSpendMinor: 1_250_000n,
    visitCount: 7,
    lastPurchaseDaysAgo: 12,
    firstPurchaseDaysAgo: 400,
    tags: ['vip', 'wholesale'],
    city: 'Pune',
    isB2b: true,
  }),
  meera: facts({
    lifetimeSpendMinor: 45_000n,
    visitCount: 1,
    lastPurchaseDaysAgo: 95,
    firstPurchaseDaysAgo: 95,
    tags: ['new'],
    city: 'Mumbai',
    isB2b: false,
  }),
  walkin: facts({
    lifetimeSpendMinor: 0n,
    visitCount: 0,
    lastPurchaseDaysAgo: null,
    firstPurchaseDaysAgo: null,
    tags: [],
    city: null,
    isB2b: false,
  }),
};

describe('segmentToSql', () => {
  it('quotes literals safely and inlines values', () => {
    expect(sqlLiteral("o'neil")).toBe("'o''neil'");
    expect(sqlLiteral('back\\slash')).toBe("'back\\slash'");
    const sql = segmentToSql(
      valid({
        all: [
          { fact: 'city', op: '=', value: "O'Neil town" },
          { fact: 'tags', op: 'contains_any', value: ["a'b", 'c'] },
          { fact: 'tags', op: 'not_contains', value: 'x' },
          { fact: 'city', op: 'not_in', value: ['a', 'b'] },
          { fact: 'city', op: 'not_in', value: [] },
          { fact: 'city', op: 'in', value: [] },
          { fact: 'is_b2b', op: '=', value: false },
          { any: [] },
        ],
      }),
    );
    expect(sql).toBe(
      "((lower(f.city) = 'o''neil town') and (f.tags && array['a''b','c']::text[]) and (not (f.tags @> array['x']::text[])) and (lower(f.city) not in ('a','b')) and (f.city is not null) and false and (f.is_b2b = false) and false)",
    );
    expect(segmentToSql({ all: [] })).toBe('true');
  });

  it('computes whole days ago', () => {
    const now = new Date('2026-04-10T12:00:00.000Z');
    expect(daysAgo(null, now)).toBeNull();
    expect(daysAgo(new Date('2026-04-09T13:00:00.000Z'), now)).toBe(0);
    expect(daysAgo(new Date('2026-04-09T11:00:00.000Z'), now)).toBe(1);
    expect(daysAgo(new Date('2026-03-01T00:00:00.000Z'), now)).toBe(40);
  });
});

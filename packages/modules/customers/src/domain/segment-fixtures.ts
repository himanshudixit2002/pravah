/**
 * Shared fixtures for the segment DSL: the same conditions, expected SQL and expected memberships are
 * asserted by `segment-dsl.test.ts` (TypeScript) and `supabase/tests/customers.sql` (pgTAP), which is
 * how the two evaluators are kept in agreement. Facts of `ravi`, `meera` and `walkin` are seeded there.
 */
export interface SegmentFixture {
  readonly name: string;
  readonly conditions: unknown;
  readonly sql: string;
  readonly expected: Readonly<Record<'ravi' | 'meera' | 'walkin', boolean>>;
}

export const SEGMENT_FIXTURES: readonly SegmentFixture[] = [
  {
    name: 'big spenders',
    conditions: { all: [{ fact: 'lifetime_spend', op: '>=', value: 1000000 }] },
    sql: '((f.lifetime_spend_minor >= 1000000))',
    expected: { ravi: true, meera: false, walkin: false },
  },
  {
    name: 'inactive 90 days',
    conditions: { all: [{ fact: 'last_purchase_days_ago', op: '>', value: 90 }] },
    sql: '((f.last_purchase_days_ago > 90))',
    expected: { ravi: false, meera: true, walkin: false },
  },
  {
    name: 'never purchased is excluded by !=',
    conditions: {
      all: [
        { fact: 'visit_count', op: '!=', value: 7 },
        { fact: 'last_purchase_days_ago', op: '!=', value: 1 },
      ],
    },
    sql: '((f.visit_count <> 7) and (f.last_purchase_days_ago <> 1))',
    expected: { ravi: false, meera: true, walkin: false },
  },
  {
    name: 'vip or b2b in pune',
    conditions: {
      any: [
        { fact: 'tags', op: 'contains', value: 'VIP' },
        {
          all: [
            { fact: 'is_b2b', op: '=', value: true },
            { fact: 'city', op: '=', value: 'Pune' },
          ],
        },
      ],
    },
    sql: "((f.tags @> array['vip']::text[]) or ((f.is_b2b = true) and (lower(f.city) = 'pune')))",
    expected: { ravi: true, meera: false, walkin: false },
  },
  {
    name: 'city list with quote',
    conditions: { all: [{ fact: 'city', op: 'in', value: ['Mumbai', "O'Neil"] }] },
    sql: "((lower(f.city) in ('mumbai','o''neil')))",
    expected: { ravi: false, meera: true, walkin: false },
  },
  {
    name: 'not in list ignores null city',
    conditions: { all: [{ fact: 'city', op: 'not_in', value: ['pune'] }] },
    sql: "((lower(f.city) not in ('pune')))",
    expected: { ravi: false, meera: true, walkin: false },
  },
  {
    name: 'no tags',
    conditions: {
      all: [
        { fact: 'tags', op: 'not_contains', value: 'vip' },
        { fact: 'tags', op: 'contains_any', value: ['new', 'x'] },
      ],
    },
    sql: "((not (f.tags @> array['vip']::text[])) and (f.tags && array['new','x']::text[]))",
    expected: { ravi: false, meera: true, walkin: false },
  },
  {
    name: 'first purchase within a year',
    conditions: {
      all: [
        { fact: 'first_purchase_days_ago', op: '<=', value: 365 },
        { fact: 'visit_count', op: '>=', value: 1 },
      ],
    },
    sql: '((f.first_purchase_days_ago <= 365) and (f.visit_count >= 1))',
    expected: { ravi: false, meera: true, walkin: false },
  },
  {
    name: 'everyone',
    conditions: { all: [] },
    sql: 'true',
    expected: { ravi: true, meera: true, walkin: true },
  },
  {
    name: 'nobody',
    conditions: { any: [] },
    sql: 'false',
    expected: { ravi: false, meera: false, walkin: false },
  },
];

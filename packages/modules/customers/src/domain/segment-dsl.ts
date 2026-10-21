import { err, ok, type Result } from '@pravah/kernel';
import { CustomerErrors } from './errors';

/**
 * Segment conditions are a small JSON DSL evaluated twice: in TypeScript (`evaluateSegment`, for
 * Customer 360 and rewards facts) and in SQL (`segmentToSql`, mirrored by `app.segment_to_sql`, for
 * `customers_in_segment` and previews). Both translations are tested against the same fixtures.
 *
 * Money facts are in minor units (paise) so SQL compares integers; the UI converts from rupees.
 */
export const SEGMENT_FACTS = {
  lifetime_spend: 'number',
  visit_count: 'number',
  last_purchase_days_ago: 'number',
  first_purchase_days_ago: 'number',
  tags: 'tags',
  city: 'string',
  is_b2b: 'boolean',
} as const;
export type SegmentFactName = keyof typeof SEGMENT_FACTS;
type FactKind = (typeof SEGMENT_FACTS)[SegmentFactName];

export const NUMBER_OPS = ['=', '!=', '>', '>=', '<', '<='] as const;
export const STRING_OPS = ['=', '!=', 'in', 'not_in'] as const;
export const TAG_OPS = ['contains', 'not_contains', 'contains_any'] as const;
export const BOOLEAN_OPS = ['='] as const;
export type SegmentOp =
  (typeof NUMBER_OPS)[number] | (typeof STRING_OPS)[number] | (typeof TAG_OPS)[number];

export type SegmentValue = number | string | boolean | readonly string[];

export interface SegmentLeaf {
  readonly fact: SegmentFactName;
  readonly op: SegmentOp;
  readonly value: SegmentValue;
}

export type SegmentGroup =
  { readonly all: readonly SegmentCondition[] } | { readonly any: readonly SegmentCondition[] };
export type SegmentCondition = SegmentLeaf | SegmentGroup;
/** The root is always a group. */
export type SegmentConditions = SegmentGroup;

/** What the DSL is evaluated against. Null purchase dates make every numeric comparison false, as in SQL. */
export interface SegmentFacts {
  readonly lifetimeSpendMinor: bigint;
  readonly visitCount: number;
  readonly lastPurchaseDaysAgo: number | null;
  readonly firstPurchaseDaysAgo: number | null;
  readonly tags: readonly string[];
  readonly city: string | null;
  readonly isB2b: boolean;
}

export const MAX_SEGMENT_DEPTH = 4;
export const MAX_SEGMENT_LEAVES = 50;
const STRING_VALUE_MAX = 100;
const ARRAY_VALUE_MAX = 50;

/** Column names of `app.customer_segment_facts`, the view the SQL translation targets. */
const SQL_COLUMNS: Readonly<Record<SegmentFactName, string>> = {
  lifetime_spend: 'f.lifetime_spend_minor',
  visit_count: 'f.visit_count',
  last_purchase_days_ago: 'f.last_purchase_days_ago',
  first_purchase_days_ago: 'f.first_purchase_days_ago',
  tags: 'f.tags',
  city: 'f.city',
  is_b2b: 'f.is_b2b',
};

function invalid(reason: string, details: Record<string, unknown> = {}) {
  return err(CustomerErrors.SegmentInvalid({ reason, ...details }));
}

function isFactName(value: unknown): value is SegmentFactName {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SEGMENT_FACTS, value);
}

function hasControlCharacter(s: string): boolean {
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const s = value.trim().toLowerCase().replace(/\s+/g, ' ');
  // Control characters never belong in a city or tag and would break the SQL literal agreement.
  if (s.length === 0 || s.length > STRING_VALUE_MAX || hasControlCharacter(s)) return null;
  return s;
}

function isOp<T extends readonly SegmentOp[]>(ops: T, value: unknown): value is T[number] {
  return typeof value === 'string' && (ops as readonly string[]).includes(value);
}

function validateLeaf(raw: Record<string, unknown>, path: string): Result<SegmentLeaf> {
  const { fact, op, value } = raw;
  if (!isFactName(fact)) return invalid('unknown fact', { path, fact });
  const kind: FactKind = SEGMENT_FACTS[fact];
  switch (kind) {
    case 'number': {
      if (!isOp(NUMBER_OPS, op)) return invalid('bad op', { path, op });
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        return invalid('expected a non-negative integer', { path });
      }
      return ok({ fact, op, value });
    }
    case 'boolean': {
      if (!isOp(BOOLEAN_OPS, op)) return invalid('bad op', { path, op });
      if (typeof value !== 'boolean') return invalid('expected a boolean', { path });
      return ok({ fact, op, value });
    }
    case 'string': {
      if (!isOp(STRING_OPS, op)) return invalid('bad op', { path, op });
      if (op === 'in' || op === 'not_in') {
        const list = validateStringList(value, path);
        return list.ok ? ok({ fact, op, value: list.value }) : list;
      }
      const s = cleanString(value);
      return s === null ? invalid('expected a short string', { path }) : ok({ fact, op, value: s });
    }
    case 'tags': {
      if (!isOp(TAG_OPS, op)) return invalid('bad op', { path, op });
      if (op === 'contains_any') {
        const list = validateStringList(value, path);
        return list.ok ? ok({ fact, op, value: list.value }) : list;
      }
      const s = cleanString(value);
      return s === null ? invalid('expected a tag', { path }) : ok({ fact, op, value: s });
    }
  }
}

function validateStringList(value: unknown, path: string): Result<readonly string[]> {
  if (!Array.isArray(value) || value.length > ARRAY_VALUE_MAX) {
    return invalid('expected a list of strings', { path });
  }
  const out: string[] = [];
  for (const item of value as unknown[]) {
    const s = cleanString(item);
    if (s === null) return invalid('expected a list of short strings', { path });
    if (!out.includes(s)) out.push(s);
  }
  return ok(out);
}

interface Counter {
  leaves: number;
}

function validateNode(
  raw: unknown,
  depth: number,
  path: string,
  counter: Counter,
): Result<SegmentCondition> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return invalid('expected an object', { path });
  }
  const node = raw as Record<string, unknown>;
  const groupKey = 'all' in node ? 'all' : 'any' in node ? 'any' : null;
  if (groupKey !== null) {
    if (depth > MAX_SEGMENT_DEPTH) return invalid('nested too deeply', { path });
    const children = node[groupKey];
    if (!Array.isArray(children)) return invalid(`${groupKey} must be a list`, { path });
    const parsed: SegmentCondition[] = [];
    for (const [index, child] of (children as unknown[]).entries()) {
      const r = validateNode(child, depth + 1, `${path}.${groupKey}[${index}]`, counter);
      if (!r.ok) return r;
      parsed.push(r.value);
    }
    return ok(groupKey === 'all' ? { all: parsed } : { any: parsed });
  }
  counter.leaves += 1;
  if (counter.leaves > MAX_SEGMENT_LEAVES) return invalid('too many conditions', { path });
  return validateLeaf(node, path);
}

/** Validates untrusted JSON into typed conditions. The root must be an `all`/`any` group. */
export function validateSegmentConditions(raw: unknown): Result<SegmentConditions> {
  const parsed = validateNode(raw, 1, '$', { leaves: 0 });
  if (!parsed.ok) return parsed;
  if (!('all' in parsed.value) && !('any' in parsed.value)) {
    return invalid('root must be an all/any group', { path: '$' });
  }
  return ok(parsed.value);
}

export function isSegmentGroup(condition: SegmentCondition): condition is SegmentGroup {
  return 'all' in condition || 'any' in condition;
}

function compareNumbers(actual: number | bigint | null, op: SegmentOp, expected: number): boolean {
  if (actual === null) return false;
  const a = typeof actual === 'bigint' ? actual : BigInt(actual);
  const e = BigInt(expected);
  switch (op) {
    case '=':
      return a === e;
    case '!=':
      return a !== e;
    case '>':
      return a > e;
    case '>=':
      return a >= e;
    case '<':
      return a < e;
    case '<=':
      return a <= e;
    case 'in':
    case 'not_in':
    case 'contains':
    case 'not_contains':
    case 'contains_any':
      return false;
  }
}

function evaluateLeaf(leaf: SegmentLeaf, facts: SegmentFacts): boolean {
  switch (leaf.fact) {
    case 'lifetime_spend':
      return compareNumbers(facts.lifetimeSpendMinor, leaf.op, leaf.value as number);
    case 'visit_count':
      return compareNumbers(facts.visitCount, leaf.op, leaf.value as number);
    case 'last_purchase_days_ago':
      return compareNumbers(facts.lastPurchaseDaysAgo, leaf.op, leaf.value as number);
    case 'first_purchase_days_ago':
      return compareNumbers(facts.firstPurchaseDaysAgo, leaf.op, leaf.value as number);
    case 'is_b2b':
      return facts.isB2b === (leaf.value as boolean);
    case 'city': {
      // SQL three-valued logic: a null city makes every comparison false, including `!=` and `not_in`.
      if (facts.city === null) return false;
      const city = facts.city.trim().toLowerCase().replace(/\s+/g, ' ');
      if (leaf.op === 'in') return (leaf.value as readonly string[]).includes(city);
      if (leaf.op === 'not_in') return !(leaf.value as readonly string[]).includes(city);
      return leaf.op === '=' ? city === leaf.value : city !== leaf.value;
    }
    case 'tags': {
      if (leaf.op === 'contains_any') {
        return (leaf.value as readonly string[]).some((t) => facts.tags.includes(t));
      }
      const has = facts.tags.includes(leaf.value as string);
      return leaf.op === 'contains' ? has : !has;
    }
  }
}

/** Pure evaluation of validated conditions against one customer's facts. */
export function evaluateSegment(conditions: SegmentCondition, facts: SegmentFacts): boolean {
  if (isSegmentGroup(conditions)) {
    if ('all' in conditions) return conditions.all.every((c) => evaluateSegment(c, facts));
    return conditions.any.some((c) => evaluateSegment(c, facts));
  }
  return evaluateLeaf(conditions, facts);
}

/** Standard-conforming SQL string literal: single quotes doubled, no backslash escapes. */
export function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function sqlArray(values: readonly string[]): string {
  return values.length === 0
    ? 'array[]::text[]'
    : `array[${values.map(sqlLiteral).join(',')}]::text[]`;
}

function leafToSql(leaf: SegmentLeaf): string {
  const column = SQL_COLUMNS[leaf.fact];
  switch (leaf.fact) {
    case 'lifetime_spend':
    case 'visit_count':
    case 'last_purchase_days_ago':
    case 'first_purchase_days_ago':
      return `(${column} ${leaf.op === '!=' ? '<>' : leaf.op} ${String(leaf.value)})`;
    case 'is_b2b':
      return `(${column} = ${leaf.value === true ? 'true' : 'false'})`;
    case 'city': {
      if (leaf.op === 'in' || leaf.op === 'not_in') {
        const list = leaf.value as readonly string[];
        if (list.length === 0) return leaf.op === 'in' ? 'false' : `(${column} is not null)`;
        const inList = list.map(sqlLiteral).join(',');
        return `(lower(${column}) ${leaf.op === 'in' ? 'in' : 'not in'} (${inList}))`;
      }
      return `(lower(${column}) ${leaf.op === '=' ? '=' : '<>'} ${sqlLiteral(leaf.value as string)})`;
    }
    case 'tags': {
      if (leaf.op === 'contains_any')
        return `(${column} && ${sqlArray(leaf.value as readonly string[])})`;
      const contains = `(${column} @> ${sqlArray([leaf.value as string])})`;
      return leaf.op === 'contains' ? contains : `(not ${contains})`;
    }
  }
}

/**
 * Translates validated conditions into a SQL boolean expression over the alias `f` of
 * `app.customer_segment_facts`. Literals are inlined with standard quoting; `app.segment_to_sql`
 * produces byte-identical output for the same JSON, which the fixtures in both test suites prove.
 */
export function segmentToSql(conditions: SegmentCondition): string {
  if (isSegmentGroup(conditions)) {
    if ('all' in conditions) {
      if (conditions.all.length === 0) return 'true';
      return `(${conditions.all.map(segmentToSql).join(' and ')})`;
    }
    if (conditions.any.length === 0) return 'false';
    return `(${conditions.any.map(segmentToSql).join(' or ')})`;
  }
  return leafToSql(conditions);
}

/** Whole days between two instants, floored, as the SQL view computes `*_days_ago`. */
export function daysAgo(at: Date | null, now: Date): number | null {
  if (at === null) return null;
  return Math.floor((now.getTime() - at.getTime()) / 86_400_000);
}

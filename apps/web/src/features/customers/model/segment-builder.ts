import {
  BOOLEAN_OPS,
  MAX_SEGMENT_DEPTH,
  MAX_SEGMENT_LEAVES,
  NUMBER_OPS,
  SEGMENT_FACTS,
  STRING_OPS,
  TAG_OPS,
  type SegmentCondition,
  type SegmentConditions,
  type SegmentFactName,
  type SegmentLeaf,
  type SegmentOp,
} from '@pravah/customers';
import { Money } from '@pravah/kernel';

/**
 * The segment builder's editable tree and its translation to and from the customers module's
 * segment DSL (`{ all: [...] }` / `{ any: [...] }` of `{ fact, op, value }` leaves). Values stay raw
 * text while editing; `toSegmentConditions` parses them (rupees become paise for lifetime spend,
 * lists are comma separated) and reports every problem per row, so the UI can point at it.
 */
export type MatchMode = 'all' | 'any';

export interface BuilderRule {
  readonly kind: 'rule';
  readonly id: string;
  readonly fact: SegmentFactName;
  readonly op: SegmentOp;
  /** Raw input: "10000" (₹), "90" (days), "pune, mumbai", "true". */
  readonly value: string;
}

export interface BuilderGroup {
  readonly kind: 'group';
  readonly id: string;
  readonly match: MatchMode;
  readonly children: readonly BuilderNode[];
}

export type BuilderNode = BuilderRule | BuilderGroup;

export type FactKind = (typeof SEGMENT_FACTS)[SegmentFactName];

export const FACT_NAMES = Object.keys(SEGMENT_FACTS) as SegmentFactName[];

/** Facts measured in rupees in the UI and in paise in the DSL. */
const MONEY_FACTS: ReadonlySet<SegmentFactName> = new Set(['lifetime_spend']);
const CURRENCY = 'INR';

export function factKind(fact: SegmentFactName): FactKind {
  return SEGMENT_FACTS[fact];
}

export function isMoneyFact(fact: SegmentFactName): boolean {
  return MONEY_FACTS.has(fact);
}

export function opsFor(fact: SegmentFactName): readonly SegmentOp[] {
  switch (factKind(fact)) {
    case 'number':
      return NUMBER_OPS;
    case 'string':
      return STRING_OPS;
    case 'tags':
      return TAG_OPS;
    case 'boolean':
      return BOOLEAN_OPS;
  }
}

/** Ops whose value is a list ("in Pune, Mumbai"). */
export function isListOp(op: SegmentOp): boolean {
  return op === 'in' || op === 'not_in' || op === 'contains_any';
}

/** Hands out node ids for React keys without randomness (the builder owns the counter). */
export class NodeIds {
  private next = 0;

  constructor(private readonly prefix = 'n') {}

  take(): string {
    this.next += 1;
    return `${this.prefix}${this.next}`;
  }
}

export function newRule(ids: NodeIds, fact: SegmentFactName = 'lifetime_spend'): BuilderRule {
  const [op] = opsFor(fact);
  return {
    kind: 'rule',
    id: ids.take(),
    fact,
    op: op ?? '=',
    value: factKind(fact) === 'boolean' ? 'true' : '',
  };
}

export function newGroup(ids: NodeIds, match: MatchMode = 'all'): BuilderGroup {
  return { kind: 'group', id: ids.take(), match, children: [newRule(ids)] };
}

/** Changing the fact keeps the op when the new fact allows it and resets an incompatible value. */
export function changeFact(rule: BuilderRule, fact: SegmentFactName): BuilderRule {
  if (fact === rule.fact) return rule;
  const ops = opsFor(fact);
  const op = ops.includes(rule.op) ? rule.op : (ops[0] ?? '=');
  const sameKind = factKind(fact) === factKind(rule.fact) && !isMoneyFact(fact);
  const value = factKind(fact) === 'boolean' ? 'true' : sameKind ? rule.value : '';
  return { ...rule, fact, op, value };
}

// ---- tree edits (immutable) ------------------------------------------------------------------

export function updateNode(
  group: BuilderGroup,
  id: string,
  change: (node: BuilderNode) => BuilderNode,
): BuilderGroup {
  if (group.id === id) {
    const next = change(group);
    return next.kind === 'group' ? next : group;
  }
  return {
    ...group,
    children: group.children.map((child) => {
      if (child.id === id) return change(child);
      return child.kind === 'group' ? updateNode(child, id, change) : child;
    }),
  };
}

export function removeNode(group: BuilderGroup, id: string): BuilderGroup {
  return {
    ...group,
    children: group.children
      .filter((child) => child.id !== id)
      .map((child) => (child.kind === 'group' ? removeNode(child, id) : child)),
  };
}

export function appendChild(group: BuilderGroup, parentId: string, node: BuilderNode): BuilderGroup {
  return updateNode(group, parentId, (target) =>
    target.kind === 'group' ? { ...target, children: [...target.children, node] } : target,
  );
}

export function depthOf(group: BuilderGroup): number {
  const nested = group.children.filter((child): child is BuilderGroup => child.kind === 'group');
  return 1 + Math.max(0, ...nested.map(depthOf));
}

export function leafCount(group: BuilderGroup): number {
  return group.children.reduce(
    (count, child) => count + (child.kind === 'rule' ? 1 : leafCount(child)),
    0,
  );
}

// ---- builder -> DSL ---------------------------------------------------------------------------

export type BuilderIssueCode =
  | 'VALUE_REQUIRED'
  | 'VALUE_NOT_A_NUMBER'
  | 'VALUE_NEGATIVE'
  | 'VALUE_TOO_LONG'
  | 'GROUP_EMPTY'
  | 'TOO_DEEP'
  | 'TOO_MANY_RULES';

export interface BuilderIssue {
  readonly nodeId: string;
  readonly code: BuilderIssueCode;
}

export type BuildResult =
  | { readonly ok: true; readonly conditions: SegmentConditions }
  | { readonly ok: false; readonly issues: readonly BuilderIssue[] };

const MAX_TEXT = 100;

function splitList(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(',')
        .map((part) => part.trim().toLowerCase().replace(/\s+/g, ' '))
        .filter(Boolean),
    ),
  ];
}

function parseCount(raw: string): number | BuilderIssueCode {
  const text = raw.trim().replace(/,/g, '');
  if (text === '') return 'VALUE_REQUIRED';
  if (!/^-?\d+$/.test(text)) return 'VALUE_NOT_A_NUMBER';
  const value = Number(text);
  if (value < 0) return 'VALUE_NEGATIVE';
  return Number.isSafeInteger(value) ? value : 'VALUE_NOT_A_NUMBER';
}

/** Rupees as typed ("10,000.50") to paise; the DSL compares integers. */
function parseRupees(raw: string): number | BuilderIssueCode {
  const text = raw.trim().replace(/,/g, '');
  if (text === '') return 'VALUE_REQUIRED';
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) return 'VALUE_NOT_A_NUMBER';
  const paise = Money.fromMajor(text, CURRENCY).amount;
  if (paise < 0n) return 'VALUE_NEGATIVE';
  const value = Number(paise);
  return Number.isSafeInteger(value) ? value : 'VALUE_NOT_A_NUMBER';
}

function ruleToLeaf(rule: BuilderRule): SegmentLeaf | BuilderIssueCode {
  const kind = factKind(rule.fact);
  if (kind === 'number') {
    const value = isMoneyFact(rule.fact) ? parseRupees(rule.value) : parseCount(rule.value);
    return typeof value === 'number' ? { fact: rule.fact, op: rule.op, value } : value;
  }
  if (kind === 'boolean') return { fact: rule.fact, op: '=', value: rule.value !== 'false' };
  if (isListOp(rule.op)) {
    const list = splitList(rule.value);
    if (list.length === 0) return 'VALUE_REQUIRED';
    if (list.some((item) => item.length > MAX_TEXT)) return 'VALUE_TOO_LONG';
    return { fact: rule.fact, op: rule.op, value: list };
  }
  const text = rule.value.trim().toLowerCase().replace(/\s+/g, ' ');
  if (text === '') return 'VALUE_REQUIRED';
  if (text.length > MAX_TEXT) return 'VALUE_TOO_LONG';
  return { fact: rule.fact, op: rule.op, value: text };
}

function groupToCondition(group: BuilderGroup, issues: BuilderIssue[]): SegmentConditions {
  if (group.children.length === 0) issues.push({ nodeId: group.id, code: 'GROUP_EMPTY' });
  const children: SegmentCondition[] = [];
  for (const child of group.children) {
    if (child.kind === 'group') {
      children.push(groupToCondition(child, issues));
      continue;
    }
    const leaf = ruleToLeaf(child);
    if (typeof leaf === 'string') issues.push({ nodeId: child.id, code: leaf });
    else children.push(leaf);
  }
  return group.match === 'all' ? { all: children } : { any: children };
}

/** The DSL for the tree, or every problem found (per node) when it cannot be built yet. */
export function toSegmentConditions(root: BuilderGroup): BuildResult {
  const issues: BuilderIssue[] = [];
  if (depthOf(root) > MAX_SEGMENT_DEPTH) issues.push({ nodeId: root.id, code: 'TOO_DEEP' });
  if (leafCount(root) > MAX_SEGMENT_LEAVES) {
    issues.push({ nodeId: root.id, code: 'TOO_MANY_RULES' });
  }
  const conditions = groupToCondition(root, issues);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, conditions };
}

// ---- DSL -> builder (editing a saved segment) ---------------------------------------------------

function isGroup(condition: SegmentCondition): condition is SegmentConditions {
  return 'all' in condition || 'any' in condition;
}

function leafValueText(leaf: SegmentLeaf): string {
  const { value } = leaf;
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'number' && isMoneyFact(leaf.fact)) {
    return Money.of(BigInt(value), CURRENCY).toMajorString().replace(/\.00$/, '');
  }
  return String(value);
}

export function fromSegmentConditions(conditions: SegmentConditions, ids: NodeIds): BuilderGroup {
  const match: MatchMode = 'all' in conditions ? 'all' : 'any';
  const list = 'all' in conditions ? conditions.all : conditions.any;
  return {
    kind: 'group',
    id: ids.take(),
    match,
    children: list.map((condition): BuilderNode => {
      if (isGroup(condition)) return fromSegmentConditions(condition, ids);
      return {
        kind: 'rule',
        id: ids.take(),
        fact: condition.fact,
        op: condition.op,
        value: leafValueText(condition),
      };
    }),
  };
}

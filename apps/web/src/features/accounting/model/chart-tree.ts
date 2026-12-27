import { type AccountType } from '@pravah/accounting';
import { type AccountOption } from './account-options';

/**
 * The chart of accounts as the screen shows it: the five types, then each type's groups (the
 * template's presentation groups or custom ones), then accounts nested under their parents.
 */
export const ACCOUNT_TYPE_ORDER: readonly AccountType[] = [
  'asset',
  'liability',
  'equity',
  'income',
  'expense',
];

export interface ChartNode {
  readonly account: AccountOption;
  /** Signed balance in minor units (debit positive for debit-normal accounts), when known. */
  readonly balance: string | null;
  readonly children: readonly ChartNode[];
}

export interface ChartGroup {
  readonly groupKey: string;
  readonly nodes: readonly ChartNode[];
  readonly accountCount: number;
}

export interface ChartSection {
  readonly type: AccountType;
  readonly groups: readonly ChartGroup[];
  readonly accountCount: number;
}

const byCode = (a: AccountOption, b: AccountOption) =>
  a.code.localeCompare(b.code, 'en', { numeric: true });

/** Case-insensitive match on code, name or group; empty query matches everything. */
export function matchesQuery(account: AccountOption, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  return (
    account.code.toLowerCase().includes(needle) ||
    account.name.toLowerCase().includes(needle) ||
    account.groupKey.toLowerCase().includes(needle)
  );
}

/**
 * Builds the tree. An account whose parent is filtered out (or missing) shows at its group's top
 * level, so a search never hides a match behind a collapsed parent.
 */
export function buildChartTree(
  accounts: readonly AccountOption[],
  options: {
    readonly query?: string;
    readonly includeInactive?: boolean;
    readonly balances?: ReadonlyMap<string, string>;
  } = {},
): ChartSection[] {
  const query = options.query ?? '';
  const visible = accounts.filter(
    (account) => (options.includeInactive || account.isActive) && matchesQuery(account, query),
  );
  const visibleIds = new Set(visible.map((account) => account.id));
  const parentOf = (account: AccountOption): string | null => {
    const parent = account.parentId;
    return parent !== null && visibleIds.has(parent) ? parent : null;
  };
  const childrenOf = new Map<string, AccountOption[]>();
  for (const account of visible) {
    const parent = parentOf(account);
    if (parent !== null) childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), account]);
  }
  const node = (account: AccountOption, depth: number): ChartNode => ({
    account,
    balance: options.balances?.get(account.id) ?? null,
    // Depth is bounded so a malformed parent cycle can never recurse forever.
    children:
      depth > 6
        ? []
        : (childrenOf.get(account.id) ?? []).sort(byCode).map((c) => node(c, depth + 1)),
  });
  return ACCOUNT_TYPE_ORDER.map((type) => {
    const ofType = visible.filter((account) => account.type === type);
    const groupKeys = [...new Set(ofType.map((account) => account.groupKey))];
    const groups = groupKeys
      .map((groupKey) => {
        const inGroup = ofType.filter((account) => account.groupKey === groupKey);
        const roots = inGroup.filter((account) => parentOf(account) === null).sort(byCode);
        return {
          groupKey,
          nodes: roots.map((account) => node(account, 0)),
          accountCount: inGroup.length,
        };
      })
      .sort((a, b) => {
        const first = (group: ChartGroup) => group.nodes[0]?.account.code ?? '';
        return first(a).localeCompare(first(b), 'en', { numeric: true });
      });
    return { type, groups, accountCount: ofType.length };
  }).filter((section) => section.accountCount > 0);
}

/** Every group key in use for a type, for the "group" field of the account form. */
export function groupKeysFor(accounts: readonly AccountOption[], type: AccountType): string[] {
  return [
    ...new Set(accounts.filter((account) => account.type === type).map((a) => a.groupKey)),
  ].sort();
}

/** `operating_expenses` → `Operating expenses`, for custom groups without a translation. */
export function humanizeKey(key: string): string {
  const words = key.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A group key from a typed name: `Staff welfare` → `staff_welfare`. */
export function toGroupKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

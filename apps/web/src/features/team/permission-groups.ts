/**
 * The custom-role builder's model: the permission catalog grouped by area, and the pure
 * selection rules (group toggles, what the author may grant). Labels arrive translated from the
 * server, so this file holds no copy.
 */

export interface PermissionOption {
  readonly key: string;
  readonly label: string;
}

export interface PermissionGroup {
  readonly key: string;
  readonly label: string;
  readonly permissions: readonly PermissionOption[];
}

export interface CatalogEntry {
  readonly key: string;
  readonly groupKey: string;
}

/** Areas in the order the dashboard sidebar presents them; unknown areas follow alphabetically. */
export const AREA_ORDER = [
  'organization',
  'team',
  'billing',
  'catalog',
  'inventory',
  'purchasing',
  'sales',
  'orders',
  'customers',
  'accounting',
  'reporting',
  'rewards',
  'engagement',
  'marketplace',
  'reviews',
  'files',
  'notifications',
] as const;

function areaRank(groupKey: string): number {
  const index = (AREA_ORDER as readonly string[]).indexOf(groupKey);
  return index === -1 ? AREA_ORDER.length : index;
}

/** Groups catalog entries by area (stable order), permissions sorted by label inside a group. */
export function groupPermissions<T extends CatalogEntry>(
  catalog: readonly T[],
  labelOf: (entry: T) => string,
  groupLabelOf: (groupKey: string) => string,
): PermissionGroup[] {
  const groups = new Map<string, PermissionOption[]>();
  for (const entry of catalog) {
    const list = groups.get(entry.groupKey) ?? [];
    list.push({ key: entry.key, label: labelOf(entry) });
    groups.set(entry.groupKey, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => areaRank(a) - areaRank(b) || a.localeCompare(b))
    .map(([key, permissions]) => ({
      key,
      label: groupLabelOf(key),
      permissions: [...permissions].sort((a, b) => a.label.localeCompare(b.label)),
    }));
}

export type GroupState = 'all' | 'some' | 'none';

export function groupState(group: PermissionGroup, selected: ReadonlySet<string>): GroupState {
  const count = group.permissions.filter((permission) => selected.has(permission.key)).length;
  if (count === 0) return 'none';
  return count === group.permissions.length ? 'all' : 'some';
}

/** The author's own permissions decide what they may grant (`'*'` grants everything). */
export function canGrant(granted: '*' | ReadonlySet<string>, key: string): boolean {
  return granted === '*' || granted.has(key);
}

/**
 * Toggles a whole area: when every grantable permission is on, they all go off; otherwise every
 * grantable one goes on. Permissions the author cannot grant are never changed.
 */
export function toggleGroup(
  selected: ReadonlySet<string>,
  group: PermissionGroup,
  granted: '*' | ReadonlySet<string>,
): Set<string> {
  const grantable = group.permissions
    .map((permission) => permission.key)
    .filter((key) => canGrant(granted, key));
  const next = new Set(selected);
  const allOn = grantable.length > 0 && grantable.every((key) => next.has(key));
  for (const key of grantable) {
    if (allOn) next.delete(key);
    else next.add(key);
  }
  return next;
}

export function togglePermission(selected: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(selected);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** Stable, sorted list for the use case (it sorts too; this keeps diffs and tests readable). */
export function toPermissionList(selected: ReadonlySet<string>): string[] {
  return [...selected].sort();
}

const SYSTEM_ROLE_KEYS = new Set([
  'owner',
  'admin',
  'manager',
  'accountant',
  'cashier',
  'inventory',
  'marketing',
  'viewer',
]);

/**
 * A role key from its name: lower snake case, starting with a letter, 2-40 characters, never a
 * built-in key ("Store Manager" → "store_manager", "Manager" → "manager_custom").
 */
export function roleKeyFromName(name: string): string {
  const base = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+/, '')
    .replace(/_+$/, '')
    .slice(0, 40)
    .replace(/_+$/, '');
  const key = base.length >= 2 ? base : `role_${base}`.slice(0, 40);
  return SYSTEM_ROLE_KEYS.has(key) ? `${key}_custom` : key;
}

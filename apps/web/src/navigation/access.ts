import { type FeatureKey } from '@pravah/kernel';
import {
  type NavAccess,
  type NavGroup,
  type NavItem,
  type VisibleNavGroup,
  type VisibleNavItem,
} from './types';

export function hasNavPermission(access: NavAccess, permission: string | undefined): boolean {
  if (permission === undefined || access.permissions === '*') return true;
  return access.permissions.includes(permission);
}

export function isFeatureEnabled(access: NavAccess, feature: FeatureKey | undefined): boolean {
  return feature === undefined || access.features[feature] === true;
}

/** Items without the permission disappear; items outside the plan stay visible but locked. */
export function visibleItem<K extends string>(
  item: NavItem<K>,
  access: NavAccess,
): VisibleNavItem<K> | null {
  if (!hasNavPermission(access, item.permission)) return null;
  return { ...item, state: isFeatureEnabled(access, item.feature) ? 'available' : 'locked' };
}

export function visibleItems<K extends string>(
  items: readonly NavItem<K>[],
  access: NavAccess,
): readonly VisibleNavItem<K>[] {
  return items
    .map((item) => visibleItem(item, access))
    .filter((item): item is VisibleNavItem<K> => item !== null);
}

export function visibleGroups<G extends string, K extends string>(
  groups: readonly NavGroup<G, K>[],
  access: NavAccess,
): readonly VisibleNavGroup<G, K>[] {
  return groups
    .map((group) => ({ key: group.key, items: visibleItems(group.items, access) }))
    .filter((group) => group.items.length > 0);
}

/** Every distinct plan feature a set of items depends on (the layout checks only these). */
export function featuresUsedBy(items: readonly NavItem[]): readonly FeatureKey[] {
  const features = new Set<FeatureKey>();
  for (const item of items) if (item.feature) features.add(item.feature);
  return [...features];
}

/**
 * `/app/acme/sales/invoices/42` belongs to the `sales/invoices` item. The longest segment wins so a
 * nested item (`accounting/banking`) is preferred over its parent (`accounting`).
 */
export function activeItemKey<K extends string>(
  items: readonly NavItem<K>[],
  relativePath: string,
): K | undefined {
  const path = relativePath.replace(/^\/+|\/+$/g, '');
  let best: { key: K; length: number } | undefined;
  for (const item of items) {
    const segment = item.segment ?? '';
    const matches =
      segment === '' ? path === '' : path === segment || path.startsWith(`${segment}/`);
    if (matches && (best === undefined || segment.length > best.length)) {
      best = { key: item.key, length: segment.length };
    }
  }
  return best?.key;
}

/** True when a path below an area root belongs to a registered item (or a page beneath one). */
export function isKnownSegmentPath(
  items: readonly NavItem[],
  segments: readonly string[],
): boolean {
  const path = segments.join('/');
  return items.some(
    (item) =>
      item.segment !== null && (path === item.segment || path.startsWith(`${item.segment}/`)),
  );
}

/** `/app/acme` + `products` → `/app/acme/products`. */
export function hrefFor(base: string, segment: string | null): string {
  return segment ? `${base}/${segment}` : base;
}

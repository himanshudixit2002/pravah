import { type FeatureKey } from '@pravah/kernel';
import { type LucideIcon } from 'lucide-react';

/**
 * One navigation destination. `key` is stable and typed as a message key of its area, so an item
 * without a label is a compile error (`nav.<area>.items.<key>`). `segment` is the path below the
 * area root (`null` = the root itself).
 */
export interface NavItem<TKey extends string = string> {
  readonly key: TKey;
  readonly segment: string | null;
  readonly icon: LucideIcon;
  /** Hidden from members who lack it (RLS enforces it again). */
  readonly permission?: string | undefined;
  /** Shown with a lock and an upgrade prompt when the plan does not include it. */
  readonly feature?: FeatureKey | undefined;
  /** Extra palette search terms, in addition to the translated label. */
  readonly keywords?: readonly string[] | undefined;
  /** "mod+k"-style shortcut shown in the palette and the shortcuts help. */
  readonly shortcut?: string | undefined;
}

export interface NavGroup<TGroup extends string = string, TKey extends string = string> {
  readonly key: TGroup;
  readonly items: readonly NavItem<TKey>[];
}

/** What the signed-in member may see: their permissions (`'*'` = everything) and plan features. */
export interface NavAccess {
  readonly permissions: '*' | readonly string[];
  readonly features: Readonly<Partial<Record<FeatureKey, boolean>>>;
}

export type NavItemState = 'available' | 'locked';

export interface VisibleNavItem<TKey extends string = string> extends NavItem<TKey> {
  readonly state: NavItemState;
}

export interface VisibleNavGroup<TGroup extends string = string, TKey extends string = string> {
  readonly key: TGroup;
  readonly items: readonly VisibleNavItem<TKey>[];
}

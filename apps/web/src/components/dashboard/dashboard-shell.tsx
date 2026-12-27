'use client';

import type { Route } from 'next';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useMemo, type ReactNode } from 'react';
import { AreaCommandPalette } from '@/components/command-palette/area-command-palette';
import { createSearchProvider } from '@/components/command-palette/search-provider';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { LocaleSwitcher } from '@/components/preferences/locale-switcher';
import { ThemeMenu } from '@/components/preferences/theme-menu';
import { ShellFrame } from '@/components/shell/shell-frame';
import { type SidebarNavGroup } from '@/components/shell/sidebar-nav';
import { UserMenu } from '@/components/shell/user-menu';
import { activeItemKey, hrefFor, visibleGroups, visibleItems } from '@/navigation/access';
import {
  DASHBOARD_CREATE_ACTIONS,
  DASHBOARD_NAV,
  dashboardBase,
  isDashboardRecordKind,
  type DashboardCreateKey,
  type DashboardItemKey,
} from '@/navigation/dashboard';
import { type NavAccess } from '@/navigation/types';
import { searchDashboard } from '@/server/actions/search';
import { BranchSwitcher, type SwitcherBranch } from './branch-switcher';
import { OrgSwitcher, type SwitcherOrganization } from './org-switcher';

export interface DashboardShellProps {
  readonly orgSlug: string;
  readonly access: NavAccess;
  readonly organizations: readonly SwitcherOrganization[];
  readonly organizationSlugs: Readonly<Record<string, string>>;
  readonly branches: readonly SwitcherBranch[];
  readonly selectedBranchId: string | null;
  readonly identifier: string;
  readonly isPlatformAdmin: boolean;
  readonly showAccountant: boolean;
  /** Rendered on the server (plan, trial, dunning) and slotted into the topbar. */
  readonly planBadge: ReactNode;
  readonly children: ReactNode;
}

/**
 * The business dashboard frame: sidebar grouped per SPEC (filtered by permission, plan-locked
 * items marked), organization switcher, command palette, branch switcher, plan badge,
 * notifications, language, theme and the user menu.
 */
export function DashboardShell({
  orgSlug,
  access,
  organizations,
  organizationSlugs,
  branches,
  selectedBranchId,
  identifier,
  isPlatformAdmin,
  showAccountant,
  planBadge,
  children,
}: DashboardShellProps) {
  const t = useTranslations('nav.dashboard');
  const tPalette = useTranslations('nav.palette');
  const pathname = usePathname();
  const router = useRouter();
  const base = dashboardBase(orgSlug);

  // Records (invoices, customers, products, campaigns) through reporting's dashboard search.
  const searchProviders = useMemo(
    () => [
      createSearchProvider({
        id: 'records',
        heading: tPalette('groups.search'),
        search: (query) => searchDashboard({ orgSlug, query }),
        navigate: (href) => router.push(href as Route),
        kindLabel: (kind) => (isDashboardRecordKind(kind) ? tPalette(`kinds.${kind}`) : ''),
      }),
    ],
    [orgSlug, router, tPalette],
  );

  const groups = useMemo(() => visibleGroups(DASHBOARD_NAV, access), [access]);
  const items = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const createActions = useMemo(() => visibleItems(DASHBOARD_CREATE_ACTIONS, access), [access]);
  const relative = pathname.startsWith(base) ? pathname.slice(base.length) : '';
  const activeKey = activeItemKey(items, relative);

  const sidebarGroups: SidebarNavGroup[] = groups.map((group) => ({
    key: group.key,
    label: t(`groups.${group.key}`),
    items: group.items.map((item) => ({
      key: item.key,
      href: hrefFor(base, item.segment),
      label: t(`items.${item.key}`),
      icon: item.icon,
      locked: item.state === 'locked',
    })),
  }));

  const itemLabel = useCallback((key: DashboardItemKey) => t(`items.${key}`), [t]);
  const createLabel = useCallback((key: DashboardCreateKey) => t(`create.${key}`), [t]);

  return (
    <ShellFrame
      sidebarHeader={<OrgSwitcher currentSlug={orgSlug} organizations={organizations} />}
      groups={sidebarGroups}
      activeKey={activeKey}
      lockedLabel={t('locked')}
      topbar={
        <>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <AreaCommandPalette
              base={base}
              items={items}
              createActions={createActions}
              itemLabel={itemLabel}
              createLabel={createLabel}
              providers={searchProviders}
            />
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <div className="hidden md:block">
              <BranchSwitcher orgSlug={orgSlug} branches={branches} selectedId={selectedBranchId} />
            </div>
            {planBadge}
            <NotificationBell organizationSlugs={organizationSlugs} />
            <LocaleSwitcher className="hidden sm:inline-flex" />
            <ThemeMenu className="hidden sm:inline-flex" />
            <UserMenu
              identifier={identifier}
              isPlatformAdmin={isPlatformAdmin}
              showAccountant={showAccountant}
            />
          </div>
        </>
      }
    >
      {children}
    </ShellFrame>
  );
}

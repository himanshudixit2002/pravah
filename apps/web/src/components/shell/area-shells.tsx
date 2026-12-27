'use client';

import { Badge } from '@pravah/ui-web/components/badge';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, type ReactNode } from 'react';
import { AreaCommandPalette } from '@/components/command-palette/area-command-palette';
import { LocaleSwitcher } from '@/components/preferences/locale-switcher';
import { ThemeMenu } from '@/components/preferences/theme-menu';
import { activeItemKey, hrefFor } from '@/navigation/access';
import {
  ACCOUNTANT_NAV,
  ADMIN_ITEMS,
  ADMIN_NAV,
  type AccountantItemKey,
  type AdminItemKey,
} from '@/navigation/areas';
import { type VisibleNavItem } from '@/navigation/types';
import { BrandLockup } from './brand-mark';
import { ShellFrame } from './shell-frame';
import { UserMenu } from './user-menu';

interface AreaUser {
  readonly identifier: string;
  readonly isPlatformAdmin: boolean;
  readonly showAccountant: boolean;
}

function relativeTo(pathname: string, base: string): string {
  return pathname.startsWith(base) ? pathname.slice(base.length) : '';
}

const NO_CREATE_ACTIONS: readonly VisibleNavItem<never>[] = [];
const noCreateLabel = (key: never): string => key;

function Topbar<K extends string>({
  base,
  items,
  itemLabel,
  user,
}: {
  readonly base: string;
  readonly items: readonly VisibleNavItem<K>[];
  readonly itemLabel: (key: K) => string;
  readonly user: AreaUser;
}) {
  return (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <AreaCommandPalette
          base={base}
          items={items}
          createActions={NO_CREATE_ACTIONS}
          itemLabel={itemLabel}
          createLabel={noCreateLabel}
        />
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <LocaleSwitcher className="hidden sm:inline-flex" />
        <ThemeMenu className="hidden sm:inline-flex" />
        <UserMenu
          identifier={user.identifier}
          isPlatformAdmin={user.isPlatformAdmin}
          showAccountant={user.showAccountant}
        />
      </div>
    </>
  );
}

const ADMIN_BASE = '/admin';
const ADMIN_PALETTE_ITEMS: readonly VisibleNavItem<AdminItemKey>[] = ADMIN_ITEMS.map((item) => ({
  ...item,
  state: 'available',
}));

/** The platform admin console frame (only rendered for platform admins). */
export function AdminShell({
  user,
  children,
}: {
  readonly user: AreaUser;
  readonly children: ReactNode;
}) {
  const t = useTranslations('nav.admin');
  const tCommon = useTranslations('common');
  const tAdmin = useTranslations('admin');
  const pathname = usePathname();
  const itemLabel = useCallback((key: AdminItemKey) => t(`items.${key}`), [t]);
  return (
    <ShellFrame
      sidebarHeader={
        <span className="flex items-center gap-2 px-1">
          <BrandLockup name={tCommon('appName')} />
          <Badge variant="destructive" size="sm">
            {tAdmin('badge')}
          </Badge>
        </span>
      }
      groups={ADMIN_NAV.map((group) => ({
        key: group.key,
        label: t(`groups.${group.key}`),
        items: group.items.map((item) => ({
          key: item.key,
          href: hrefFor(ADMIN_BASE, item.segment),
          label: t(`items.${item.key}`),
          icon: item.icon,
        })),
      }))}
      activeKey={activeItemKey(ADMIN_ITEMS, relativeTo(pathname, ADMIN_BASE))}
      lockedLabel=""
      topbar={
        <Topbar base={ADMIN_BASE} items={ADMIN_PALETTE_ITEMS} itemLabel={itemLabel} user={user} />
      }
    >
      {children}
    </ShellFrame>
  );
}

const ACCOUNTANT_BASE = '/accountant';
const ACCOUNTANT_PALETTE_ITEMS: readonly VisibleNavItem<AccountantItemKey>[] = ACCOUNTANT_NAV.map(
  (item) => ({ ...item, state: 'available' }),
);

/** The accountant workspace frame: every client business in one place. */
export function AccountantShell({
  user,
  children,
}: {
  readonly user: AreaUser;
  readonly children: ReactNode;
}) {
  const t = useTranslations('nav.accountant');
  const tCommon = useTranslations('common');
  const pathname = usePathname();
  const itemLabel = useCallback((key: AccountantItemKey) => t(`items.${key}`), [t]);
  return (
    <ShellFrame
      sidebarHeader={<BrandLockup name={tCommon('appName')} className="px-1" />}
      groups={[
        {
          key: 'workspace',
          label: t('title'),
          items: ACCOUNTANT_NAV.map((item) => ({
            key: item.key,
            href: hrefFor(ACCOUNTANT_BASE, item.segment),
            label: t(`items.${item.key}`),
            icon: item.icon,
          })),
        },
      ]}
      activeKey={activeItemKey(ACCOUNTANT_NAV, relativeTo(pathname, ACCOUNTANT_BASE))}
      lockedLabel=""
      topbar={
        <Topbar
          base={ACCOUNTANT_BASE}
          items={ACCOUNTANT_PALETTE_ITEMS}
          itemLabel={itemLabel}
          user={user}
        />
      }
    >
      {children}
    </ShellFrame>
  );
}

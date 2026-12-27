'use client';

import { AppShell } from '@pravah/ui-web/layout/app-shell';
import { Sidebar, SidebarContent, SidebarHeader } from '@pravah/ui-web/layout/sidebar';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { SidebarNav, type SidebarNavGroup } from './sidebar-nav';

export interface ShellFrameProps {
  /** Top of the sidebar: the organization switcher or the area's brand. */
  readonly sidebarHeader: ReactNode;
  readonly groups: readonly SidebarNavGroup[];
  readonly activeKey: string | undefined;
  readonly lockedLabel: string;
  readonly topbar: ReactNode;
  readonly children: ReactNode;
}

/**
 * ui-web's `AppShell` (sidebar that becomes a sheet below `lg`, collapses to a rail with ⌘B,
 * sticky topbar, skip link) with translated labels and link-based navigation.
 */
export function ShellFrame({
  sidebarHeader,
  groups,
  activeKey,
  lockedLabel,
  topbar,
  children,
}: ShellFrameProps) {
  const t = useTranslations('common.a11y');
  return (
    <AppShell
      labels={{ skipToContent: t('skipToContent') }}
      sidebarProps={{ labels: { toggle: t('toggleSidebar'), navigation: t('mainNavigation') } }}
      sidebar={
        <Sidebar>
          <SidebarHeader className="h-auto min-h-16 py-2">{sidebarHeader}</SidebarHeader>
          <SidebarContent>
            <SidebarNav groups={groups} activeKey={activeKey} lockedLabel={lockedLabel} />
          </SidebarContent>
        </Sidebar>
      }
      topbar={topbar}
    >
      {children}
    </AppShell>
  );
}

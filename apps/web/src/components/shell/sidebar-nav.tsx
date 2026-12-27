'use client';

import { cn } from '@/lib/cn';
import { Tooltip, TooltipContent, TooltipTrigger } from '@pravah/ui-web/components/tooltip';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  useSidebar,
} from '@pravah/ui-web/layout/sidebar';
import { Lock, type LucideIcon } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';

export interface SidebarNavItem {
  readonly key: string;
  readonly href: string;
  readonly label: string;
  readonly icon: LucideIcon;
  /** Outside the plan: still navigable (the page shows the upgrade prompt), marked with a lock. */
  readonly locked?: boolean;
}

export interface SidebarNavGroup {
  readonly key: string;
  readonly label?: string;
  readonly items: readonly SidebarNavItem[];
}

/**
 * A real `<a>` for every destination (new tab, prefetch, link semantics), styled like ui-web's
 * `SidebarMenuButton`. That component's `asChild` cannot wrap a link because it nests its own
 * label element, so the link variant lives here.
 */
function SidebarLink({
  item,
  active,
  lockedLabel,
}: {
  readonly item: SidebarNavItem;
  readonly active: boolean;
  readonly lockedLabel: string;
}) {
  const { collapsed, isMobile, setOpenMobile } = useSidebar();
  const rail = collapsed && !isMobile;
  const Icon = item.icon;
  const link = (
    <Link
      href={item.href as Route}
      aria-current={active ? 'page' : undefined}
      data-active={active ? '' : undefined}
      onClick={() => {
        if (isMobile) setOpenMobile(false);
      }}
      className={cn(
        'flex min-h-10 w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium text-sidebar-foreground pointer-coarse:min-h-11',
        'transition-[background-color,color] duration-fast',
        'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
        'outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'data-active:bg-sidebar-primary/10 data-active:text-sidebar-primary',
        '[&_svg]:size-5 [&_svg]:shrink-0',
        rail && 'justify-center px-0',
      )}
    >
      <Icon aria-hidden="true" />
      <span className={cn('flex-1 truncate', rail && 'sr-only')}>{item.label}</span>
      {item.locked && !rail ? (
        <Lock
          aria-label={lockedLabel}
          role="img"
          className="ml-auto size-3.5 text-muted-foreground"
        />
      ) : null}
    </Link>
  );
  if (!rail) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  );
}

export function SidebarNav({
  groups,
  activeKey,
  lockedLabel,
}: {
  readonly groups: readonly SidebarNavGroup[];
  readonly activeKey: string | undefined;
  readonly lockedLabel: string;
}) {
  return (
    <>
      {groups.map((group) => (
        <SidebarGroup key={group.key}>
          {group.label ? <SidebarGroupLabel>{group.label}</SidebarGroupLabel> : null}
          <SidebarMenu>
            {group.items.map((item) => (
              <SidebarMenuItem key={item.key}>
                <SidebarLink
                  item={item}
                  active={item.key === activeKey}
                  lockedLabel={lockedLabel}
                />
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      ))}
    </>
  );
}

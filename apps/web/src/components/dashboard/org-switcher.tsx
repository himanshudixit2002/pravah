'use client';

import { Button } from '@pravah/ui-web/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pravah/ui-web/components/dropdown-menu';
import { useSidebar } from '@pravah/ui-web/layout/sidebar';
import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ROUTES } from '@/lib/routing/paths';
import { dashboardBase } from '@/navigation/dashboard';
import { roleLabelKey } from './roles';

export interface SwitcherOrganization {
  readonly slug: string;
  readonly name: string;
  readonly roleKey: string;
}

/**
 * The fast organization switcher (owners with two shops, accountants with ten clients): every
 * active membership, the current one checked; switching is a plain navigation.
 */
export function OrgSwitcher({
  currentSlug,
  organizations,
}: {
  readonly currentSlug: string;
  readonly organizations: readonly SwitcherOrganization[];
}) {
  const t = useTranslations('dashboard.shell.orgSwitcher');
  const tRoles = useTranslations('dashboard.roles');
  const { collapsed, isMobile } = useSidebar();
  const current = organizations.find((org) => org.slug === currentSlug);
  const initial = (current?.name ?? currentSlug).charAt(0).toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-12 w-full justify-start gap-3 px-2"
          aria-label={t('label')}
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-sm font-semibold text-primary-foreground">
            {initial}
          </span>
          {collapsed && !isMobile ? null : (
            <>
              <span className="grid min-w-0 flex-1 text-left">
                <span className="truncate text-sm font-semibold">
                  {current?.name ?? currentSlug}
                </span>
                {current ? (
                  <span className="truncate text-xs text-muted-foreground">
                    {tRoles(roleLabelKey(current.roleKey))}
                  </span>
                ) : null}
              </span>
              <ChevronsUpDown aria-hidden="true" className="size-4 text-muted-foreground" />
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>{t('heading')}</DropdownMenuLabel>
        {organizations.map((org) => (
          <DropdownMenuItem key={org.slug} asChild>
            <Link
              href={dashboardBase(org.slug) as Route}
              aria-current={org.slug === currentSlug ? 'page' : undefined}
            >
              <span className="grid min-w-0 flex-1">
                <span className="truncate">{org.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {tRoles(roleLabelKey(org.roleKey))}
                </span>
              </span>
              {org.slug === currentSlug ? (
                <Check aria-label={t('current')} role="img" className="size-4" />
              ) : null}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={ROUTES.onboarding as Route}>
            <Plus aria-hidden="true" /> {t('create')}
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

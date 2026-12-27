'use client';

import { Avatar, AvatarFallback, initialsOf } from '@pravah/ui-web/components/avatar';
import { Button } from '@pravah/ui-web/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pravah/ui-web/components/dropdown-menu';
import { Briefcase, Building, LogOut, ShieldCheck, User } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useTransition } from 'react';
import { ROUTES } from '@/lib/routing/paths';
import { signOut } from '@/server/actions/session';
import { showErrorToast } from '@/lib/toast-on-demand';

export interface UserMenuProps {
  /** Email or phone: what the user signed in with. */
  readonly identifier: string;
  readonly isPlatformAdmin: boolean;
  /** Shown to members who hold the accountant role somewhere. */
  readonly showAccountant: boolean;
}

export function UserMenu({ identifier, isPlatformAdmin, showAccountant }: UserMenuProps) {
  const t = useTranslations('nav.userMenu');
  const tActions = useTranslations('common.actions');
  const [pending, startTransition] = useTransition();

  const onSignOut = () => {
    startTransition(async () => {
      const result = await signOut({});
      if (result && !result.ok) void showErrorToast(result.error.message);
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('label')} loading={pending}>
          <Avatar className="size-8">
            <AvatarFallback>{initialsOf(identifier)}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <span className="block text-xs text-muted-foreground">{t('signedInAs')}</span>
          <span className="block truncate font-medium">{identifier}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link href={ROUTES.account as Route}>
              <User aria-hidden="true" /> {t('account')}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={ROUTES.dashboardPicker as Route}>
              <Building aria-hidden="true" /> {t('dashboard')}
            </Link>
          </DropdownMenuItem>
          {showAccountant ? (
            <DropdownMenuItem asChild>
              <Link href={ROUTES.accountant as Route}>
                <Briefcase aria-hidden="true" /> {t('accountant')}
              </Link>
            </DropdownMenuItem>
          ) : null}
          {isPlatformAdmin ? (
            <DropdownMenuItem asChild>
              <Link href={ROUTES.admin as Route}>
                <ShieldCheck aria-hidden="true" /> {t('admin')}
              </Link>
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onSignOut} disabled={pending}>
          <LogOut aria-hidden="true" /> {tActions('signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

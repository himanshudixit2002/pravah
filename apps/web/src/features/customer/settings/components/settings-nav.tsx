import { cn } from '@/lib/cn';
import { KeyRound, Link2, ShieldAlert, UserRound } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { accountPaths } from '../../shared/paths';
import { SETTINGS_TABS, type SettingsTab } from '../model';

const ICONS = {
  profile: UserRound,
  security: KeyRound,
  businesses: Link2,
  privacy: ShieldAlert,
} as const satisfies Record<SettingsTab, unknown>;

/**
 * The settings sections as links (`?tab=`), so each section is its own URL, renders on the server
 * with only its own data, and Back returns to the previous section.
 */
export async function SettingsNav({ active }: { readonly active: SettingsTab }) {
  const t = await getTranslations('customer.settings');
  return (
    <nav aria-label={t('sectionsLabel')} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="no-scrollbar flex gap-1 border-b border-border">
        {SETTINGS_TABS.map((tab) => {
          const Icon = ICONS[tab];
          const current = tab === active;
          return (
            <li key={tab} className="shrink-0">
              <Link
                href={accountPaths.settingsTab(tab) as Route}
                aria-current={current ? 'page' : undefined}
                scroll={false}
                className={cn(
                  '-mb-px flex min-h-10 items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap pointer-coarse:min-h-11',
                  'outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  'transition-[color,border-color] duration-fast',
                  current
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon aria-hidden="true" className="size-4" />
                {t(`tabs.${tab}`)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

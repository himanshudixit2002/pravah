'use client';

import { cn } from '@/lib/cn';
import type { Route } from 'next';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { activeItemKey, hrefFor } from '@/navigation/access';
import { ACCOUNT_NAV } from '@/navigation/areas';

const ACCOUNT_BASE = '/account';

/**
 * The account area's navigation: a horizontally scrolling tab row on phones, a vertical list from
 * `lg` up. The active item comes from the URL.
 */
export function AccountNav() {
  const t = useTranslations('nav.account');
  const pathname = usePathname();
  const relative = pathname.startsWith(ACCOUNT_BASE) ? pathname.slice(ACCOUNT_BASE.length) : '';
  const activeKey = activeItemKey(ACCOUNT_NAV, relative);
  return (
    <nav aria-label={t('title')} className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
      <ul className="no-scrollbar flex gap-1 lg:sticky lg:top-24 lg:flex-col">
        {ACCOUNT_NAV.map((item) => {
          const active = item.key === activeKey;
          const Icon = item.icon;
          return (
            <li key={item.key} className="shrink-0">
              <Link
                href={hrefFor(ACCOUNT_BASE, item.segment) as Route}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap pointer-coarse:min-h-11',
                  'outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  'transition-[background-color,color] duration-fast',
                  active
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                {t(`items.${item.key}`)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

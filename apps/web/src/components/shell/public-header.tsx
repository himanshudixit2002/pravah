import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Search } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { LocaleSwitcher } from '@/components/preferences/locale-switcher';
import { ThemeMenu } from '@/components/preferences/theme-menu';
import { ROUTES } from '@/lib/routing/paths';
import { PUBLIC_NAV } from '@/navigation/areas';
import { getRequestActor } from '@/server/actor';
import { BrandLockup } from './brand-mark';
import { PublicMobileMenu } from './public-mobile-menu';
import { UserMenu } from './user-menu';

/**
 * Marketplace header: brand, primary links, one search box (a plain GET form to `/search`, so it
 * works before JavaScript loads), language and theme, and the visitor's account entry.
 */
export async function PublicHeader() {
  const [t, tCommon, actor] = await Promise.all([
    getTranslations('nav.public'),
    getTranslations('common'),
    getRequestActor(),
  ]);
  const links = PUBLIC_NAV.map((link) => ({ href: link.href, label: t(`items.${link.key}`) }));
  const identifier = actor.session?.user.email ?? actor.session?.user.phone ?? null;
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-screen-xl items-center gap-3 px-4 sm:px-6">
        <PublicMobileMenu links={links} title={t('menu')} description={t('home')} />
        <Link
          href={ROUTES.home as Route}
          aria-label={t('home')}
          className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandLockup name={tCommon('appName')} />
        </Link>
        <nav aria-label={tCommon('a11y.mainNavigation')} className="ml-4 hidden md:block">
          <ul className="flex items-center gap-1">
            {links.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href as Route}
                  className="rounded-md px-3 py-2 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <form
          role="search"
          action="/search"
          method="get"
          className="ml-auto hidden flex-1 lg:block lg:max-w-sm"
        >
          <label htmlFor="site-search" className="sr-only">
            {t('searchLabel')}
          </label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="site-search"
              type="search"
              name="q"
              placeholder={t('searchPlaceholder')}
              className="pl-9"
              autoComplete="off"
            />
          </div>
        </form>
        <div className="ml-auto flex items-center gap-1 lg:ml-2">
          <LocaleSwitcher />
          <ThemeMenu />
          {identifier ? (
            <UserMenu
              identifier={identifier}
              isPlatformAdmin={actor.isPlatformAdmin}
              showAccountant={false}
            />
          ) : (
            <>
              <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
                <Link href={ROUTES.dashboardPicker as Route}>{t('forBusiness')}</Link>
              </Button>
              <Button asChild size="sm">
                <Link href={ROUTES.signIn as Route}>{tCommon('actions.signIn')}</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

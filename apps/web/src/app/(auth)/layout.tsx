import type { Route } from 'next';
import Link from 'next/link';
import { type ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { LocaleSwitcher } from '@/components/preferences/locale-switcher';
import { ThemeMenu } from '@/components/preferences/theme-menu';
import { BrandLockup } from '@/components/shell/brand-mark';
import { ROUTES } from '@/lib/routing/paths';

/**
 * Sign-in, sign-up, recovery and onboarding screens on the brand gradient, with only the controls
 * a signed-out visitor needs (home, language, theme). Each page sets its own width: the auth cards
 * are narrow, the onboarding wizard is wide.
 */
export default async function AuthLayout({ children }: { readonly children: ReactNode }) {
  const [t, tCommon] = await Promise.all([
    getTranslations('auth.layout'),
    getTranslations('common'),
  ]);
  return (
    <div className="relative isolate flex min-h-dvh flex-col">
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[radial-gradient(900px_500px_at_0%_0%,rgb(42_150_132/0.28),transparent_60%),radial-gradient(700px_400px_at_100%_100%,rgb(253_127_16/0.22),transparent_55%)]"
      />
      <header className="mx-auto flex w-full max-w-screen-xl items-center justify-between px-4 py-4 sm:px-6">
        <Link
          href={ROUTES.home as Route}
          aria-label={t('backHome')}
          className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandLockup name={tCommon('appName')} />
        </Link>
        <div className="flex items-center gap-1">
          <LocaleSwitcher />
          <ThemeMenu />
        </div>
      </header>
      <main id="main-content" className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full">{children}</div>
      </main>
      <p className="px-4 pb-8 text-center text-sm text-muted-foreground">{t('tagline')}</p>
    </div>
  );
}

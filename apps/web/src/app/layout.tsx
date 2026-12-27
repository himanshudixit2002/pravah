import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono, Manrope } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { AppProviders } from '@/components/providers/app-providers';
import { ThemeScript } from '@/components/theme/theme-script';
import { env } from '@/env';
import { getNonce } from '@/server/security/nonce';
import './globals.css';

/* Variable fonts, self-hosted by next/font. The CSS variable names are the design tokens'. */
const sans = Inter({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
  fallback: ['system-ui', 'Noto Sans Devanagari', 'sans-serif'],
});
const display = Manrope({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
  fallback: ['system-ui', 'Noto Sans Devanagari', 'sans-serif'],
});
const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
  preload: false,
});

/**
 * Every document is rendered per request: the CSP nonce (from `src/proxy.ts`) and the negotiated
 * locale are request data. Data stays cached with `'use cache'` (see `src/server/query.ts`).
 */
export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('public.meta');
  const appName = (await getTranslations('common'))('appName');
  return {
    metadataBase: new URL(env.NEXT_PUBLIC_APP_URL),
    title: { default: t('title'), template: `%s · ${appName}` },
    description: t('description'),
    applicationName: appName,
    openGraph: {
      type: 'website',
      siteName: appName,
      title: t('title'),
      description: t('description'),
      images: [{ url: '/api/og', width: 1200, height: 630 }],
    },
    twitter: { card: 'summary_large_image' },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fafaf9' },
    { media: '(prefers-color-scheme: dark)', color: '#0f0d0c' },
  ],
};

export default async function RootLayout({ children }: LayoutProps<'/'>) {
  const [locale, nonce] = await Promise.all([getLocale(), getNonce()]);
  return (
    <html
      lang={locale}
      className={`${sans.variable} ${display.variable} ${mono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <ThemeScript nonce={nonce} />
      </head>
      <body>
        <NextIntlClientProvider>
          <AppProviders>{children}</AppProviders>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

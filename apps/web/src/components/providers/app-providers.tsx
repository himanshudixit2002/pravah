'use client';

import { ThemeProvider } from '@pravah/ui-web/components/theme';
import { TooltipProvider } from '@pravah/ui-web/components/tooltip';
import { LazyMotion, MotionConfig } from 'motion/react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';

const loadMotionFeatures = () => import('@/lib/motion-features').then((mod) => mod.default);

/** Loaded after hydration: it renders nothing until the first toast. */
const Toaster = dynamic(
  () => import('@pravah/ui-web/components/toaster').then((mod) => mod.Toaster),
  { ssr: false },
);

/**
 * Client-side context for every page: theme (persisted, no flash thanks to `ThemeScript`), Motion,
 * tooltips and the toaster. TanStack Query is mounted by the signed-in areas (`QueryProvider`).
 * Everything here ships with every page, public ones included (200 kB budget): keep it small.
 *
 * Motion is ui-web's `MotionProvider` setup (`LazyMotion` strict, `reducedMotion="user"`) with the
 * animation features loaded after hydration: `MotionProvider` imports `domAnimation` statically,
 * which would put it in every page's first-load JavaScript even with a lazy `features` prop.
 */
export function AppProviders({ children }: { readonly children: ReactNode }) {
  const t = useTranslations('common.actions');
  return (
    <ThemeProvider defaultTheme="system">
      <LazyMotion features={loadMotionFeatures} strict>
        <MotionConfig reducedMotion="user">
          <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
          <Toaster closeButtonLabel={t('close')} />
        </MotionConfig>
      </LazyMotion>
    </ThemeProvider>
  );
}

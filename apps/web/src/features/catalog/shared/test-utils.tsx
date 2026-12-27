import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@pravah/ui-web/components/tooltip';
import { MotionProvider } from '@pravah/ui-web/motion/provider';
import { render, type RenderOptions, type RenderResult } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import { DEFAULT_TIME_ZONE } from '@/i18n/config';
import { intlFormats } from '@/i18n/formats';
import en from '../../../../messages/en-IN.json';

/**
 * Test helpers for the catalog, inventory and purchasing client components. jsdom has no layout
 * engine, so the observers and pointer APIs Radix, cmdk and dnd-kit touch are stubbed once, and
 * animations finish instantly so assertions see end states.
 */
const noop = (): void => undefined;

function define(target: object, key: string, value: unknown): void {
  if (!(key in target)) Object.defineProperty(target, key, { value, configurable: true });
}

class InertObserver {
  observe = noop;
  unobserve = noop;
  disconnect = noop;
  takeRecords = (): [] => [];
}

export function installDomShims(): void {
  MotionGlobalConfig.skipAnimations = true;
  define(window, 'matchMedia', (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: noop,
    removeListener: noop,
    addEventListener: noop,
    removeEventListener: noop,
    dispatchEvent: () => false,
  }));
  define(window, 'ResizeObserver', InertObserver);
  define(window, 'IntersectionObserver', InertObserver);
  const proto = window.Element.prototype;
  define(proto, 'scrollIntoView', noop);
  define(proto, 'hasPointerCapture', () => false);
  define(proto, 'setPointerCapture', noop);
  define(proto, 'releasePointerCapture', noop);
}

function Providers({
  client,
  children,
}: {
  readonly client: QueryClient;
  readonly children: ReactNode;
}) {
  return (
    <NextIntlClientProvider
      locale="en-IN"
      messages={en}
      timeZone={DEFAULT_TIME_ZONE}
      formats={intlFormats}
    >
      <QueryClientProvider client={client}>
        <MotionProvider>
          <TooltipProvider>{children}</TooltipProvider>
        </MotionProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>
  );
}

/** Renders inside the providers the app shell mounts, with the English catalog. */
export function renderWithProviders(ui: ReactElement, options?: RenderOptions): RenderResult {
  installDomShims();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(ui, {
    wrapper: ({ children }) => <Providers client={client}>{children}</Providers>,
    ...options,
  });
}

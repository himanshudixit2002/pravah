import { TooltipProvider } from '@pravah/ui-web/components/tooltip';
import { MotionProvider } from '@pravah/ui-web/motion/provider';
import { render, type RenderOptions, type RenderResult } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionGlobalConfig } from 'motion/react';
import { NextIntlClientProvider } from 'next-intl';
import { type ReactElement, type ReactNode } from 'react';
import { DEFAULT_TIME_ZONE } from '@/i18n/config';
import { intlFormats } from '@/i18n/formats';
import en from '../../../../messages/en-IN.json';

/**
 * Test helpers for the finance features' client components. jsdom has no layout engine, so the
 * observers and pointer APIs Radix and cmdk touch are stubbed; animations finish instantly so
 * assertions see end states.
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

function Providers({ children }: { readonly children: ReactNode }) {
  return (
    <NextIntlClientProvider
      locale="en-IN"
      messages={en}
      timeZone={DEFAULT_TIME_ZONE}
      formats={intlFormats}
    >
      <MotionProvider>
        <TooltipProvider>{children}</TooltipProvider>
      </MotionProvider>
    </NextIntlClientProvider>
  );
}

/** Renders inside the providers the app shell mounts, with the English catalog and a user. */
export function renderWithIntl(
  ui: ReactElement,
  options?: RenderOptions,
): RenderResult & { readonly user: ReturnType<typeof userEvent.setup> } {
  installDomShims();
  // No timer between keystrokes: assertions wait on React, not on artificial typing delays.
  const user = userEvent.setup({ delay: null });
  return { user, ...render(ui, { wrapper: Providers, ...options }) };
}

export const enMessages = en;

import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});

// Animations finish instantly so tests assert end states, not frames.
MotionGlobalConfig.skipAnimations = true;

const noop = (): void => {
  // jsdom has no layout engine; observers and pointer capture are inert.
};

// jsdom does not implement the layout and media APIs Radix, cmdk and recharts rely on.
if (typeof window !== 'undefined') {
  if (!window.matchMedia) {
    window.matchMedia = (query: string): MediaQueryList => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: noop,
      removeListener: noop,
      addEventListener: noop,
      removeEventListener: noop,
      dispatchEvent: () => false,
    });
  }
  if (!window.ResizeObserver) {
    class ResizeObserverShim {
      observe = noop;
      unobserve = noop;
      disconnect = noop;
    }
    window.ResizeObserver = ResizeObserverShim;
  }
  if (!window.IntersectionObserver) {
    class IntersectionObserverShim {
      readonly root = null;
      readonly rootMargin = '';
      readonly thresholds: readonly number[] = [];
      observe = noop;
      unobserve = noop;
      disconnect = noop;
      takeRecords = (): IntersectionObserverEntry[] => [];
    }
    window.IntersectionObserver = IntersectionObserverShim;
  }
  const elementProto = window.Element.prototype as unknown as Record<string, unknown>;
  elementProto.scrollIntoView ??= noop;
  elementProto.hasPointerCapture ??= () => false;
  elementProto.setPointerCapture ??= noop;
  elementProto.releasePointerCapture ??= noop;
  // Canvas is unavailable in jsdom; components fall back to their accessible paths.
  window.HTMLCanvasElement.prototype.getContext = () => null;
}

'use client';

import { useCallback } from 'react';
import type { Options as ConfettiOptions } from 'canvas-confetti';
import { usePrefersReducedMotion } from '../lib/use-media-query';

/** Brand colors as hex strings for the canvas (confetti cannot read CSS variables). */
const BRAND_COLORS = ['#2a9684', '#49b39f', '#fd7f10', '#ff9c37', '#ffc170', '#22c55e'];

type ConfettiFn = (options?: ConfettiOptions) => Promise<undefined> | null;

let loader: Promise<ConfettiFn> | null = null;

/** Lazy-loads canvas-confetti once; the ~10 KB module never lands in the initial bundle. */
export function loadConfetti(): Promise<ConfettiFn> {
  loader ??= import('canvas-confetti').then((mod) => mod.default as ConfettiFn);
  return loader;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

export type ConfettiPreset = 'celebrate' | 'burst' | 'fireworks' | 'rain';

export interface FireConfettiOptions extends ConfettiOptions {
  preset?: ConfettiPreset | undefined;
  /** Fireworks duration in ms. */
  durationMs?: number | undefined;
}

/**
 * Fires a confetti preset. Resolves immediately (without drawing) for reduced-motion viewers.
 * Safe to call on the server: it no-ops.
 */
export async function fireConfetti({
  preset = 'celebrate',
  durationMs = 2000,
  ...options
}: FireConfettiOptions = {}): Promise<void> {
  if (typeof window === 'undefined' || prefersReducedMotion()) return;
  const confetti = await loadConfetti();
  const base: ConfettiOptions = {
    colors: BRAND_COLORS,
    disableForReducedMotion: true,
    zIndex: 70,
    ...options,
  };
  switch (preset) {
    case 'burst':
      await confetti({
        particleCount: 80,
        spread: 70,
        startVelocity: 35,
        origin: { y: 0.6 },
        ...base,
      });
      return;
    case 'rain':
      await confetti({
        particleCount: 120,
        spread: 180,
        startVelocity: 20,
        gravity: 0.8,
        origin: { y: -0.1 },
        ticks: 300,
        ...base,
      });
      return;
    case 'fireworks': {
      const end = Date.now() + durationMs;
      const frame = (): void => {
        void confetti({
          particleCount: 6,
          angle: 60,
          spread: 55,
          origin: { x: 0, y: 0.7 },
          ...base,
        });
        void confetti({
          particleCount: 6,
          angle: 120,
          spread: 55,
          origin: { x: 1, y: 0.7 },
          ...base,
        });
        if (Date.now() < end) requestAnimationFrame(frame);
      };
      frame();
      return;
    }
    case 'celebrate':
    default:
      await Promise.all([
        confetti({
          particleCount: 60,
          spread: 60,
          startVelocity: 45,
          origin: { x: 0.2, y: 0.7 },
          ...base,
        }),
        confetti({
          particleCount: 60,
          spread: 60,
          startVelocity: 45,
          origin: { x: 0.8, y: 0.7 },
          ...base,
        }),
      ]);
  }
}

/** Stable callback that fires a preset; respects reduced motion from the React tree too. */
export function useConfetti(): (options?: FireConfettiOptions) => Promise<void> {
  const reduced = usePrefersReducedMotion();
  return useCallback(
    async (options?: FireConfettiOptions) => {
      if (reduced) return;
      await fireConfetti(options);
    },
    [reduced],
  );
}

'use client';

import {
  LazyMotion,
  MotionConfig,
  domAnimation,
  type FeatureBundle,
  type LazyFeatureBundle,
} from 'motion/react';
import type { ReactNode } from 'react';

export type MotionFeatureSet = 'animation' | 'max';

export interface MotionProviderProps {
  children: ReactNode;
  /**
   * `animation` (default) loads `domAnimation` synchronously: animations, gestures, exit.
   * `max` lazy-loads `domMax` for layout and shared-layout animations (`SharedLayoutCard`).
   */
  features?: MotionFeatureSet | FeatureBundle | LazyFeatureBundle | undefined;
  /** Throw if a `motion.*` component is used instead of `m.*` (keeps bundles small). */
  strict?: boolean | undefined;
}

const loadDomMax: LazyFeatureBundle = () => import('motion/react').then((mod) => mod.domMax);

/**
 * Mount once at the app root. Every component in this package uses `m.*` so the feature bundle is
 * the only animation code shipped. `MotionConfig reducedMotion="user"` honours the OS setting.
 */
export function MotionProvider({
  children,
  features = 'animation',
  strict = true,
}: MotionProviderProps) {
  const bundle =
    features === 'animation' ? domAnimation : features === 'max' ? loadDomMax : features;
  return (
    <LazyMotion features={bundle} strict={strict}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

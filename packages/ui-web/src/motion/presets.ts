import { motion as motionTokens } from '@pravah/design-tokens';
import type { Transition, Variants } from 'motion/react';

const ms = (value: number) => value / 1000;

/** Motion-ready transitions derived from the design tokens (durations in seconds). */
export const transitions = {
  fast: {
    duration: ms(motionTokens.duration.fast),
    ease: motionTokens.easing.standard,
  } satisfies Transition,
  base: {
    duration: ms(motionTokens.duration.base),
    ease: motionTokens.easing.standard,
  } satisfies Transition,
  slow: {
    duration: ms(motionTokens.duration.slow),
    ease: motionTokens.easing.emphasized,
  } satisfies Transition,
  slower: {
    duration: ms(motionTokens.duration.slower),
    ease: motionTokens.easing.emphasized,
  } satisfies Transition,
  decelerate: {
    duration: ms(motionTokens.duration.base),
    ease: motionTokens.easing.decelerate,
  } satisfies Transition,
  accelerate: {
    duration: ms(motionTokens.duration.fast),
    ease: motionTokens.easing.accelerate,
  } satisfies Transition,
} as const;

/** Spring presets straight from the tokens so web and native feel identical. */
export const springs = {
  gentle: { type: 'spring', ...motionTokens.spring.gentle } satisfies Transition,
  snappy: { type: 'spring', ...motionTokens.spring.snappy } satisfies Transition,
  bouncy: { type: 'spring', ...motionTokens.spring.bouncy } satisfies Transition,
  stiff: { type: 'spring', ...motionTokens.spring.stiff } satisfies Transition,
} as const;

export const staggerDelays = {
  tight: ms(motionTokens.stagger.tight),
  base: ms(motionTokens.stagger.base),
  loose: ms(motionTokens.stagger.loose),
} as const;

/** Opacity only: the safest entrance. */
export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: transitions.base },
  exit: { opacity: 0, transition: transitions.accelerate },
};

/** Rise 8px while fading in; the default for cards and sections. */
export const rise: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: transitions.slow },
  exit: { opacity: 0, y: 8, transition: transitions.accelerate },
};

/** For popovers and modals. */
export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.96 },
  visible: { opacity: 1, scale: 1, transition: springs.snappy },
  exit: { opacity: 0, scale: 0.96, transition: transitions.accelerate },
};

/** Parent variant that staggers its children; pair with `staggerItem`. */
export const staggerContainer = (
  stagger: keyof typeof staggerDelays = 'base',
  delayChildren = 0,
): Variants => ({
  hidden: {},
  visible: { transition: { staggerChildren: staggerDelays[stagger], delayChildren } },
  exit: { transition: { staggerChildren: staggerDelays.tight, staggerDirection: -1 } },
});

export const staggerItem: Variants = rise;

/** Gesture targets for `whileHover` / `whileTap`. */
export const hoverLift = { y: -4, transition: springs.snappy } as const;
export const pressScale = { scale: 0.97, transition: transitions.fast } as const;

/** Slide variants keyed by direction for carousels and step transitions. */
export const slide = (direction: 1 | -1): Variants => ({
  hidden: { opacity: 0, x: 24 * direction },
  visible: { opacity: 1, x: 0, transition: transitions.slow },
  exit: { opacity: 0, x: -24 * direction, transition: transitions.accelerate },
});

import { motion } from '@pravah/design-tokens';
import {
  Easing,
  type WithSpringConfig,
  type WithTimingConfig,
  type EasingFunctionFactory,
} from 'react-native-reanimated';

/** Durations in milliseconds, straight from the shared motion tokens. */
export const durations = motion.duration;

/** Reanimated easing factories built from the token bezier curves. */
export const easings: Record<keyof typeof motion.easing.css | 'linear', EasingFunctionFactory> = {
  standard: Easing.bezier(...motion.easing.standard),
  emphasized: Easing.bezier(...motion.easing.emphasized),
  decelerate: Easing.bezier(...motion.easing.decelerate),
  accelerate: Easing.bezier(...motion.easing.accelerate),
  linear: Easing.bezier(...motion.easing.linear),
};

/** Spring presets shared with the web (Motion) so both platforms feel the same. */
export const springs: Record<keyof typeof motion.spring, WithSpringConfig> = {
  gentle: { ...motion.spring.gentle },
  snappy: { ...motion.spring.snappy },
  bouncy: { ...motion.spring.bouncy },
  stiff: { ...motion.spring.stiff },
};

/** Stagger intervals for list entrances. */
export const staggers = motion.stagger;

/** A `withTiming` config using token durations and easings. */
export function timing(
  duration: number = durations.base,
  easing: EasingFunctionFactory = easings.standard,
): WithTimingConfig {
  return { duration, easing };
}

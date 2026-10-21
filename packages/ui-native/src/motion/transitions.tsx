import { Children, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  FadeIn as ReanimatedFadeIn,
  FadeInDown,
  FadeInLeft,
  FadeInRight,
  FadeInUp,
  FadeOut,
} from 'react-native-reanimated';
import { durations, staggers } from '../theme/motion';

export interface FadeInProps {
  readonly children: ReactNode;
  readonly delay?: number;
  readonly duration?: number;
  readonly style?: StyleProp<ViewStyle> | undefined;
}

/**
 * Fades children in on mount (and out on unmount). Layout animations honour the OS reduce-motion
 * setting on their own, so nothing extra is needed here.
 */
export function FadeIn({ children, delay = 0, duration = durations.base, style }: FadeInProps) {
  return (
    <Animated.View
      entering={ReanimatedFadeIn.duration(duration).delay(delay)}
      exiting={FadeOut.duration(durations.fast)}
      style={style}
    >
      {children}
    </Animated.View>
  );
}

export type SlideDirection = 'up' | 'down' | 'left' | 'right';

export interface SlideInProps extends FadeInProps {
  /** Where the content comes from. `up` slides upward into place. Default `up`. */
  readonly direction?: SlideDirection;
}

const SLIDE_BUILDERS = {
  up: FadeInDown,
  down: FadeInUp,
  left: FadeInRight,
  right: FadeInLeft,
} as const;

/** Slides and fades children in from a direction; springy but settled. */
export function SlideIn({
  children,
  delay = 0,
  duration = durations.slow,
  direction = 'up',
  style,
}: SlideInProps) {
  const builder = SLIDE_BUILDERS[direction];
  return (
    <Animated.View
      entering={builder.duration(duration).delay(delay).springify().damping(18).stiffness(180)}
      exiting={FadeOut.duration(durations.fast)}
      style={style}
    >
      {children}
    </Animated.View>
  );
}

export interface StaggerProps {
  readonly children: ReactNode;
  /** Delay between children in ms. Default the `base` stagger token (60ms). */
  readonly interval?: number;
  readonly initialDelay?: number;
  readonly direction?: SlideDirection;
  readonly style?: StyleProp<ViewStyle> | undefined;
  /** Style applied to each child's wrapper. */
  readonly itemStyle?: StyleProp<ViewStyle> | undefined;
}

/** Staggers each direct child's entrance; use for short lists and dashboard tiles. */
export function Stagger({
  children,
  interval = staggers.base,
  initialDelay = 0,
  direction = 'up',
  style,
  itemStyle,
}: StaggerProps) {
  return (
    <Animated.View style={style}>
      {Children.map(children, (child, index) =>
        child === null || child === undefined || child === false ? null : (
          <SlideIn
            key={index}
            direction={direction}
            delay={initialDelay + index * interval}
            style={itemStyle}
          >
            {child}
          </SlideIn>
        ),
      )}
    </Animated.View>
  );
}

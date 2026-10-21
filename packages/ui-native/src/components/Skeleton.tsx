import { palette } from '@pravah/design-tokens';
import { useEffect } from 'react';
import { View, type DimensionValue, type LayoutChangeEvent, type ViewProps } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { cn } from '../lib/cn';
import { withAlpha } from '../lib/color';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';

export interface SkeletonProps extends ViewProps {
  readonly width?: DimensionValue | undefined;
  readonly height?: DimensionValue | undefined;
  readonly radius?: number;
  /** Circle of `size`. */
  readonly circle?: number | undefined;
}

const SHIMMER_MS = 1400;
/** The band is white light crossing the muted surface, so it stays faint in dark mode. */
const SHIMMER = {
  light: withAlpha(palette.stone[0], 0.6),
  dark: withAlpha(palette.stone[0], 0.08),
};

/**
 * Placeholder block with a shimmer band that slides across on the UI thread (translateX only).
 * Under reduced motion the block is static. Hidden from screen readers; wrap a loading screen in
 * `accessibilityState={{ busy: true }}` instead.
 */
export function Skeleton({
  width = '100%',
  height = 16,
  radius = 8,
  circle,
  className,
  style,
  ...rest
}: SkeletonProps) {
  const { isDark } = useTheme();
  const reduced = useReducedMotion();
  const progress = useSharedValue(0);
  const measuredWidth = useSharedValue(0);

  useEffect(() => {
    if (reduced) return undefined;
    progress.set(
      withRepeat(withTiming(1, { duration: SHIMMER_MS, easing: Easing.linear }), -1, false),
    );
    return () => cancelAnimation(progress);
  }, [progress, reduced]);

  const bandStyle = useAnimatedStyle(() => {
    const w = measuredWidth.get();
    return { transform: [{ translateX: interpolate(progress.get(), [0, 1], [-w, w]) }] };
  });

  const onLayout = (event: LayoutChangeEvent) => measuredWidth.set(event.nativeEvent.layout.width);
  const size =
    circle === undefined
      ? { width, height, borderRadius: radius }
      : { width: circle, height: circle, borderRadius: circle / 2 };

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={onLayout}
      className={cn('overflow-hidden', tw.muted, className)}
      style={[size, style]}
      {...rest}
    >
      {reduced ? null : (
        <Animated.View
          style={[
            {
              position: 'absolute',
              top: 0,
              bottom: 0,
              width: '60%',
              backgroundColor: isDark ? SHIMMER.dark : SHIMMER.light,
            },
            bandStyle,
          ]}
        />
      )}
    </View>
  );
}

export interface SkeletonTextProps extends ViewProps {
  readonly lines?: number;
  readonly lineHeight?: number;
  readonly gap?: number;
  /** Width of the last line as a fraction, so paragraphs look natural. Default 0.6. */
  readonly lastLineWidth?: number;
}

/** A paragraph of skeleton lines. */
export function SkeletonText({
  lines = 3,
  lineHeight = 14,
  gap = 8,
  lastLineWidth = 0.6,
  style,
  ...rest
}: SkeletonTextProps) {
  return (
    <View style={[{ gap }, style]} {...rest}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton
          key={i}
          height={lineHeight}
          radius={lineHeight / 2}
          width={i === lines - 1 && lines > 1 ? `${Math.round(lastLineWidth * 100)}%` : '100%'}
        />
      ))}
    </View>
  );
}

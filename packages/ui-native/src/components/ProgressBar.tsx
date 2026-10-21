import { useEffect } from 'react';
import { View, type ViewProps } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { clamp } from '../lib/math';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';
import { durations, springs } from '../theme/motion';
import { Text } from './Text';

export type ProgressTone = 'primary' | 'accent' | 'success' | 'warning' | 'danger';

export interface ProgressBarProps extends ViewProps {
  /** 0..1. Ignored while `indeterminate`. */
  readonly value?: number;
  readonly indeterminate?: boolean;
  readonly tone?: ProgressTone;
  readonly height?: number;
  readonly label?: string | undefined;
  /** Show "42%" to the right of the label. */
  readonly showValue?: boolean;
  readonly accessibilityLabel?: string | undefined;
}

/**
 * Determinate progress scales a full-width fill from the left (transform only); indeterminate
 * slides a band back and forth. Reduced motion snaps instead of springing.
 */
export function ProgressBar({
  value = 0,
  indeterminate = false,
  tone = 'primary',
  height = 6,
  label,
  showValue = false,
  accessibilityLabel,
  className,
  ...rest
}: ProgressBarProps) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const clamped = clamp(value, 0, 1);
  const fill = useSharedValue(clamped);
  const slide = useSharedValue(0);

  useEffect(() => {
    fill.set(
      reduced
        ? withTiming(clamped, { duration: durations.fast })
        : withSpring(clamped, springs.gentle),
    );
  }, [clamped, fill, reduced]);

  useEffect(() => {
    if (!indeterminate || reduced) return undefined;
    slide.set(
      withRepeat(withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.quad) }), -1, true),
    );
    return () => cancelAnimation(slide);
  }, [indeterminate, reduced, slide]);

  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: fill.get() }] }));
  const slideStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: `${interpolate(slide.get(), [0, 1], [-100, 250])}%` }],
  }));

  const color = {
    primary: theme.colors.primary,
    accent: theme.colors.accent,
    success: theme.colors.success,
    warning: theme.colors.warning,
    danger: theme.colors.destructive,
  }[tone];
  const percent = Math.round(clamped * 100);

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityValue={
        indeterminate ? undefined : { min: 0, max: 100, now: percent, text: `${percent}%` }
      }
      className={cn('gap-1.5', className)}
      {...rest}
    >
      {label || showValue ? (
        <View className="flex-row items-center justify-between">
          {label ? <Text variant="label">{label}</Text> : <View />}
          {showValue && !indeterminate ? (
            <Text variant="caption" tone="muted">
              {`${percent}%`}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View className={cn('w-full overflow-hidden rounded-full', tw.muted)} style={{ height }}>
        {indeterminate ? (
          <Animated.View
            style={[
              {
                position: 'absolute',
                top: 0,
                bottom: 0,
                width: '40%',
                borderRadius: height,
                backgroundColor: color,
              },
              reduced ? { width: '100%', opacity: 0.5 } : slideStyle,
            ]}
          />
        ) : (
          <Animated.View
            style={[
              { height, borderRadius: height, backgroundColor: color, transformOrigin: 'left' },
              fillStyle,
            ]}
          />
        )}
      </View>
    </View>
  );
}

import { useEffect } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';

export type SpinnerSize = 'sm' | 'md' | 'lg';
export type SpinnerTone = 'primary' | 'muted' | 'onPrimary' | 'accent';

const SIZES: Record<SpinnerSize, { readonly diameter: number; readonly stroke: number }> = {
  sm: { diameter: 16, stroke: 2 },
  md: { diameter: 24, stroke: 2.5 },
  lg: { diameter: 36, stroke: 3 },
};

export interface SpinnerProps {
  readonly size?: SpinnerSize;
  readonly tone?: SpinnerTone;
  /** Screen-reader label. Default "Loading". */
  readonly accessibilityLabel?: string;
  readonly style?: StyleProp<ViewStyle> | undefined;
}

/**
 * An arc that rotates on the UI thread. It keeps turning under reduced motion (slower) because a
 * frozen spinner reads as a hang; it is small and essential feedback, not decoration.
 */
export function Spinner({
  size = 'md',
  tone = 'primary',
  accessibilityLabel = 'Loading',
  style,
}: SpinnerProps) {
  const { theme } = useTheme();
  const rotation = useSharedValue(0);
  const { diameter, stroke } = SIZES[size];

  useEffect(() => {
    rotation.set(
      withRepeat(
        withTiming(360, {
          duration: 900,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.Never,
        }),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(rotation);
  }, [rotation]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.get()}deg` }],
  }));

  const color = {
    primary: theme.colors.primary,
    muted: theme.colors.mutedForeground,
    onPrimary: theme.colors.primaryForeground,
    accent: theme.colors.accent,
  }[tone];

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy: true }}
      style={[{ width: diameter, height: diameter }, style]}
    >
      <Animated.View
        style={[
          {
            width: diameter,
            height: diameter,
            borderRadius: diameter / 2,
            borderWidth: stroke,
            borderColor: color,
            borderTopColor: 'transparent',
            opacity: 0.95,
          },
          animatedStyle,
        ]}
      />
    </View>
  );
}

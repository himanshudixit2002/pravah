import { useEffect } from 'react';
import { Pressable, View, type PressableProps } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useHaptics } from '../hooks/useHaptics';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { cn } from '../lib/cn';
import { useTheme } from '../theme/ThemeProvider';
import { durations, springs } from '../theme/motion';
import { Text } from './Text';

const TRACK_WIDTH = 50;
const TRACK_HEIGHT = 30;
const THUMB = 24;
const PADDING = 3;
const TRAVEL = TRACK_WIDTH - THUMB - PADDING * 2;

export interface SwitchProps extends Omit<PressableProps, 'onPress' | 'children' | 'style'> {
  readonly value: boolean;
  readonly onValueChange: (value: boolean) => void;
  readonly label?: string | undefined;
  readonly description?: string | undefined;
  readonly className?: string;
}

/**
 * A themed toggle. The thumb slides on a spring and the "on" track crossfades over the "off"
 * one, so only transform and opacity animate.
 */
export function Switch({
  value,
  onValueChange,
  label,
  description,
  disabled,
  className,
  accessibilityLabel,
  ...rest
}: SwitchProps) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const haptics = useHaptics();
  const progress = useSharedValue(value ? 1 : 0);

  useEffect(() => {
    progress.set(
      reduced
        ? withTiming(value ? 1 : 0, { duration: durations.fast })
        : withSpring(value ? 1 : 0, springs.snappy),
    );
  }, [value, progress, reduced]);

  const onTrackStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.get() * TRAVEL }],
  }));

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={description}
      accessibilityState={{ checked: value, disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={() => {
        haptics.selection();
        onValueChange(!value);
      }}
      hitSlop={6}
      className={cn(
        'min-h-11 flex-row items-center justify-between gap-3',
        disabled && 'opacity-50',
        className,
      )}
      {...rest}
    >
      {label || description ? (
        <View className="flex-1 gap-0.5">
          {label ? <Text variant="body">{label}</Text> : null}
          {description ? (
            <Text variant="bodySm" tone="muted">
              {description}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View
        style={{
          width: TRACK_WIDTH,
          height: TRACK_HEIGHT,
          borderRadius: TRACK_HEIGHT / 2,
          backgroundColor: theme.colors.border,
          justifyContent: 'center',
        }}
      >
        <Animated.View
          style={[
            {
              position: 'absolute',
              inset: 0,
              borderRadius: TRACK_HEIGHT / 2,
              backgroundColor: theme.colors.primary,
            },
            onTrackStyle,
          ]}
        />
        <Animated.View
          style={[
            {
              marginLeft: PADDING,
              width: THUMB,
              height: THUMB,
              borderRadius: THUMB / 2,
              backgroundColor: theme.colors.card,
              ...theme.shadows.sm,
            },
            thumbStyle,
          ]}
        />
      </View>
    </Pressable>
  );
}

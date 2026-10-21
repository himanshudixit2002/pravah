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
import { CheckIcon, MinusIcon } from '../icons';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';
import { durations, springs } from '../theme/motion';
import { Text } from './Text';

export interface CheckboxProps extends Omit<PressableProps, 'onPress' | 'children' | 'style'> {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly label?: string | undefined;
  readonly description?: string | undefined;
  readonly indeterminate?: boolean;
  readonly error?: boolean;
  readonly className?: string;
}

/** A 22pt box inside a 44pt row. The fill fades and the tick springs in; reduced motion fades only. */
export function Checkbox({
  checked,
  onChange,
  label,
  description,
  indeterminate = false,
  error = false,
  disabled,
  className,
  accessibilityLabel,
  ...rest
}: CheckboxProps) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const haptics = useHaptics();
  const on = checked || indeterminate;
  const progress = useSharedValue(on ? 1 : 0);

  useEffect(() => {
    progress.set(
      reduced
        ? withTiming(on ? 1 : 0, { duration: durations.fast })
        : withSpring(on ? 1 : 0, springs.snappy),
    );
  }, [on, progress, reduced]);

  const fillStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const markStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ scale: reduced ? 1 : 0.5 + progress.get() * 0.5 }],
  }));

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={description}
      accessibilityState={{
        checked: indeterminate ? 'mixed' : checked,
        disabled: Boolean(disabled),
      }}
      disabled={disabled}
      onPress={() => {
        haptics.selection();
        onChange(!checked);
      }}
      hitSlop={6}
      className={cn(
        'min-h-11 flex-row items-start gap-3 py-2',
        disabled && 'opacity-50',
        className,
      )}
      {...rest}
    >
      <View
        className={cn(
          'mt-0.5 h-[22px] w-[22px] items-center justify-center rounded-md border-2',
          error ? tw.borderDestructive : on ? tw.borderPrimary : tw.borderInput,
          tw.card,
        )}
      >
        <Animated.View
          style={[
            {
              position: 'absolute',
              inset: 0,
              borderRadius: 4,
              backgroundColor: theme.colors.primary,
            },
            fillStyle,
          ]}
        />
        <Animated.View style={markStyle}>
          {indeterminate ? (
            <MinusIcon size={12} color={theme.colors.primaryForeground} strokeWidth={2.5} />
          ) : (
            <CheckIcon size={13} color={theme.colors.primaryForeground} strokeWidth={2.5} />
          )}
        </Animated.View>
      </View>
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
    </Pressable>
  );
}

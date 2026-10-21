import { createContext, useContext, useEffect, type ReactNode } from 'react';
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
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';
import { durations, springs } from '../theme/motion';
import { Text } from './Text';

interface RadioGroupContextValue {
  readonly value: string | null;
  readonly onChange: (value: string) => void;
  readonly disabled: boolean;
}

const RadioGroupContext = createContext<RadioGroupContextValue | null>(null);

export interface RadioGroupProps {
  readonly value: string | null;
  readonly onChange: (value: string) => void;
  readonly disabled?: boolean;
  readonly accessibilityLabel?: string | undefined;
  readonly className?: string;
  readonly children: ReactNode;
}

/** Owns the selected value; `Radio` children read it from context. */
export function RadioGroup({
  value,
  onChange,
  disabled = false,
  accessibilityLabel,
  className,
  children,
}: RadioGroupProps) {
  return (
    <RadioGroupContext.Provider value={{ value, onChange, disabled }}>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={accessibilityLabel}
        className={cn(className)}
      >
        {children}
      </View>
    </RadioGroupContext.Provider>
  );
}

export interface RadioProps extends Omit<PressableProps, 'onPress' | 'children' | 'style'> {
  readonly value: string;
  readonly label?: string | undefined;
  readonly description?: string | undefined;
  readonly className?: string;
}

/** One option in a `RadioGroup`. The dot springs in; reduced motion fades it. */
export function Radio({
  value,
  label,
  description,
  disabled,
  className,
  accessibilityLabel,
  ...rest
}: RadioProps) {
  const group = useContext(RadioGroupContext);
  if (!group) throw new Error('Radio must be rendered inside a RadioGroup');
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const haptics = useHaptics();
  const selected = group.value === value;
  const inactive = Boolean(disabled) || group.disabled;
  const progress = useSharedValue(selected ? 1 : 0);

  useEffect(() => {
    progress.set(
      reduced
        ? withTiming(selected ? 1 : 0, { duration: durations.fast })
        : withSpring(selected ? 1 : 0, springs.snappy),
    );
  }, [selected, progress, reduced]);

  const dotStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ scale: reduced ? 1 : 0.4 + progress.get() * 0.6 }],
  }));

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={description}
      accessibilityState={{ checked: selected, disabled: Boolean(inactive) }}
      disabled={inactive}
      onPress={() => {
        if (selected) return;
        haptics.selection();
        group.onChange(value);
      }}
      hitSlop={6}
      className={cn(
        'min-h-11 flex-row items-start gap-3 py-2',
        inactive && 'opacity-50',
        className,
      )}
      {...rest}
    >
      <View
        className={cn(
          'mt-0.5 h-[22px] w-[22px] items-center justify-center rounded-full border-2',
          selected ? tw.borderPrimary : tw.borderInput,
          tw.card,
        )}
      >
        <Animated.View
          style={[
            { width: 11, height: 11, borderRadius: 6, backgroundColor: theme.colors.primary },
            dotStyle,
          ]}
        />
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

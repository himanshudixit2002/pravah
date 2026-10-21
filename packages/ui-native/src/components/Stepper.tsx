import { View, type AccessibilityActionEvent, type ViewProps } from 'react-native';
import { useHaptics } from '../hooks/useHaptics';
import { MinusIcon, PlusIcon } from '../icons';
import { clamp, roundToStep } from '../lib/math';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';
import { IconButton } from './IconButton';
import { Text } from './Text';

export interface StepperProps extends ViewProps {
  readonly value: number;
  readonly onChange: (value: number) => void;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly disabled?: boolean;
  /** Formats the displayed value, e.g. with a unit. */
  readonly format?: ((value: number) => string) | undefined;
  readonly decrementLabel?: string;
  readonly incrementLabel?: string;
  readonly accessibilityLabel?: string | undefined;
  readonly size?: 'sm' | 'md';
}

/**
 * Quantity stepper for carts and stock. Exposed as an adjustable control so VoiceOver/TalkBack
 * swipe up/down changes the value without hunting for the small buttons.
 */
export function Stepper({
  value,
  onChange,
  min = 0,
  max = Number.POSITIVE_INFINITY,
  step = 1,
  disabled = false,
  format,
  decrementLabel = 'Decrease',
  incrementLabel = 'Increase',
  accessibilityLabel,
  size = 'md',
  className,
  ...rest
}: StepperProps) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const set = (next: number) => {
    const snapped = clamp(roundToStep(next, step), min, max);
    if (snapped !== value) {
      haptics.selection();
      onChange(snapped);
    }
  };
  const canDecrement = !disabled && value > min;
  const canIncrement = !disabled && value < max;
  const shown = format ? format(value) : String(value);

  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === 'increment') set(value + step);
    if (event.nativeEvent.actionName === 'decrement') set(value - step);
  };

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{
        min,
        max: Number.isFinite(max) ? max : undefined,
        now: value,
        text: shown,
      }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={onAccessibilityAction}
      accessibilityState={{ disabled }}
      className={cn(
        'flex-row items-center self-start rounded-full border',
        tw.border,
        tw.card,
        disabled && 'opacity-50',
        className,
      )}
      {...rest}
    >
      <IconButton
        size={size === 'sm' ? 'sm' : 'md'}
        round
        variant="ghost"
        accessibilityLabel={decrementLabel}
        disabled={!canDecrement}
        haptic="none"
        onPress={() => set(value - step)}
        icon={<MinusIcon size={size === 'sm' ? 12 : 14} color={theme.colors.foreground} />}
      />
      <View className={cn('items-center', size === 'sm' ? 'min-w-8' : 'min-w-10')}>
        <Text variant={size === 'sm' ? 'label' : 'body'} weight="semibold" allowFontScaling={false}>
          {shown}
        </Text>
      </View>
      <IconButton
        size={size === 'sm' ? 'sm' : 'md'}
        round
        variant="ghost"
        accessibilityLabel={incrementLabel}
        disabled={!canIncrement}
        haptic="none"
        onPress={() => set(value + step)}
        icon={<PlusIcon size={size === 'sm' ? 12 : 14} color={theme.colors.foreground} />}
      />
    </View>
  );
}

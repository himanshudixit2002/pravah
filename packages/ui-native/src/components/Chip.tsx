import type { ReactNode } from 'react';
import { View } from 'react-native';
import { CloseIcon } from '../icons';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';
import { IconButton } from './IconButton';
import { PressableScale, type PressableScaleProps } from './PressableScale';
import { Text } from './Text';

export type ChipSize = 'sm' | 'md';

export interface ChipProps extends Omit<PressableScaleProps, 'children' | 'haptic'> {
  readonly label: string;
  readonly selected?: boolean;
  readonly leftIcon?: ReactNode;
  /** Renders a remove affordance; the chip itself stays tappable. */
  readonly onRemove?: (() => void) | undefined;
  readonly removeLabel?: string;
  readonly size?: ChipSize;
}

const SIZES: Record<ChipSize, string> = {
  sm: 'h-8 px-3 gap-1.5',
  md: 'h-10 px-4 gap-2',
};

/** Filter / selection pill. Selected state inverts to the primary colour. */
export function Chip({
  label,
  selected = false,
  leftIcon,
  onRemove,
  removeLabel = 'Remove',
  size = 'md',
  disabled,
  className,
  accessibilityLabel,
  onPress,
  ...rest
}: ChipProps) {
  const { theme } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled: Boolean(disabled) }}
      disabled={disabled}
      haptic="selection"
      onPress={onPress}
      scaleTo={0.95}
      hitSlop={size === 'sm' ? 6 : 2}
      containerStyle={{ alignSelf: 'flex-start' }}
      className={cn(
        'flex-row items-center rounded-full border',
        SIZES[size],
        selected ? cn(tw.primary, tw.borderPrimary) : cn(tw.card, tw.border),
        disabled && 'opacity-50',
        className,
      )}
      {...rest}
    >
      {leftIcon}
      <Text
        variant={size === 'sm' ? 'caption' : 'label'}
        weight="medium"
        tone={selected ? 'onPrimary' : 'default'}
      >
        {label}
      </Text>
      {onRemove ? (
        <View className="-mr-2">
          <IconButton
            size="sm"
            round
            variant="ghost"
            accessibilityLabel={`${removeLabel} ${label}`}
            haptic="selection"
            disabled={disabled}
            onPress={onRemove}
            icon={
              <CloseIcon
                size={10}
                color={selected ? theme.colors.primaryForeground : theme.colors.mutedForeground}
              />
            }
          />
        </View>
      ) : null}
    </PressableScale>
  );
}

import type { ReactNode } from 'react';
import { View } from 'react-native';
import { ChevronIcon } from '../icons';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';
import { PressableScale, type PressableScaleProps } from './PressableScale';
import { Text } from './Text';

export interface ListItemProps extends Omit<PressableScaleProps, 'children' | 'haptic'> {
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly leading?: ReactNode;
  readonly trailing?: ReactNode;
  /** Show a chevron on the right (default true when pressable and no `trailing`). */
  readonly chevron?: boolean | undefined;
  readonly selected?: boolean;
  readonly destructive?: boolean;
  /** Draw a hairline below the item. */
  readonly divider?: boolean;
}

/** A row for lists and menus: 44pt minimum, leading/trailing slots, optional chevron. */
export function ListItem({
  title,
  subtitle,
  leading,
  trailing,
  chevron,
  selected = false,
  destructive = false,
  divider = false,
  disabled,
  onPress,
  className,
  accessibilityLabel,
  ...rest
}: ListItemProps) {
  const { theme } = useTheme();
  const pressable = onPress !== undefined;
  const showChevron = chevron ?? (pressable && trailing === undefined);
  const content = (
    <>
      {leading ? <View className="mr-3">{leading}</View> : null}
      <View className="flex-1 gap-0.5">
        <Text
          variant="body"
          tone={destructive ? 'danger' : 'default'}
          weight={selected ? 'semibold' : 'regular'}
          numberOfLines={2}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text variant="bodySm" tone="muted" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ? <View className="ml-3">{trailing}</View> : null}
      {showChevron ? (
        <View className="ml-3">
          <ChevronIcon color={theme.colors.mutedForeground} />
        </View>
      ) : null}
    </>
  );
  const rowClass = cn(
    'min-h-14 flex-row items-center px-4 py-3',
    selected && tw.secondary,
    divider && cn('border-b', tw.border),
    disabled && 'opacity-50',
    className,
  );

  if (!pressable) {
    return (
      <View className={rowClass} accessibilityLabel={accessibilityLabel ?? title}>
        {content}
      </View>
    );
  }

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}, ${subtitle}` : title)}
      accessibilityState={{ selected, disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      scaleTo={0.99}
      haptic="selection"
      className={rowClass}
      {...rest}
    >
      {content}
    </PressableScale>
  );
}

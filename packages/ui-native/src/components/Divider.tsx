import { View, type ViewProps } from 'react-native';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { Text } from './Text';

export interface DividerProps extends ViewProps {
  readonly orientation?: 'horizontal' | 'vertical';
  /** Horizontal inset in px (e.g. to align with list text). */
  readonly inset?: number;
  /** Label centred on the line, e.g. "or". */
  readonly label?: string | undefined;
}

/** Hairline separator; vertical dividers stretch to their row height. */
export function Divider({
  orientation = 'horizontal',
  inset = 0,
  label,
  className,
  style,
  ...rest
}: DividerProps) {
  if (orientation === 'vertical') {
    return (
      <View
        accessibilityElementsHidden
        className={cn('w-px self-stretch', tw.divider, className)}
        style={[{ marginVertical: inset }, style]}
        {...rest}
      />
    );
  }
  if (label) {
    return (
      <View
        className={cn('flex-row items-center gap-3', className)}
        style={[{ marginHorizontal: inset }, style]}
        {...rest}
      >
        <View className={cn('h-px flex-1', tw.divider)} />
        <Text variant="caption" tone="muted">
          {label}
        </Text>
        <View className={cn('h-px flex-1', tw.divider)} />
      </View>
    );
  }
  return (
    <View
      accessibilityElementsHidden
      className={cn('h-px', tw.divider, className)}
      style={[{ marginHorizontal: inset }, style]}
      {...rest}
    />
  );
}

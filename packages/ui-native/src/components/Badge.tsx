import type { ReactNode } from 'react';
import { View, type ViewProps } from 'react-native';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { Text, type TextTone } from './Text';

export type BadgeTone =
  'neutral' | 'primary' | 'accent' | 'success' | 'warning' | 'danger' | 'info';
export type BadgeVariant = 'subtle' | 'solid' | 'outline';
export type BadgeSize = 'sm' | 'md';

interface ToneStyle {
  readonly subtle: string;
  readonly solid: string;
  readonly outline: string;
  readonly subtleText: TextTone;
  readonly solidText: TextTone;
}

const TONES: Record<BadgeTone, ToneStyle> = {
  neutral: {
    subtle: tw.muted,
    solid: 'bg-foreground dark:bg-foreground-dark',
    outline: tw.border,
    subtleText: 'default',
    solidText: 'inverse',
  },
  primary: {
    subtle: 'bg-teal-100 dark:bg-teal-900',
    solid: tw.primary,
    outline: tw.borderPrimary,
    subtleText: 'primary',
    solidText: 'onPrimary',
  },
  accent: {
    subtle: 'bg-saffron-100 dark:bg-saffron-900',
    solid: tw.accent,
    outline: 'border-accent dark:border-accent-dark',
    subtleText: 'accent',
    solidText: 'default',
  },
  success: {
    subtle: 'bg-green-100 dark:bg-green-700/30',
    solid: tw.success,
    outline: 'border-success dark:border-success-dark',
    subtleText: 'success',
    solidText: 'onPrimary',
  },
  warning: {
    subtle: 'bg-amber-100 dark:bg-amber-700/30',
    solid: tw.warning,
    outline: 'border-warning dark:border-warning-dark',
    subtleText: 'warning',
    solidText: 'default',
  },
  danger: {
    subtle: 'bg-red-100 dark:bg-red-700/30',
    solid: tw.destructive,
    outline: tw.borderDestructive,
    subtleText: 'danger',
    solidText: 'onPrimary',
  },
  info: {
    subtle: 'bg-blue-100 dark:bg-blue-600/30',
    solid: tw.info,
    outline: 'border-info dark:border-info-dark',
    subtleText: 'info',
    solidText: 'onPrimary',
  },
};

export interface BadgeProps extends ViewProps {
  readonly label: string;
  readonly tone?: BadgeTone;
  readonly variant?: BadgeVariant;
  readonly size?: BadgeSize;
  readonly icon?: ReactNode;
}

/** Status pill. Not interactive; wrap in a pressable if it must be. */
export function Badge({
  label,
  tone = 'neutral',
  variant = 'subtle',
  size = 'md',
  icon,
  className,
  ...rest
}: BadgeProps) {
  const styles = TONES[tone];
  const textTone: TextTone = variant === 'solid' ? styles.solidText : styles.subtleText;
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={label}
      className={cn(
        'flex-row items-center self-start rounded-full',
        size === 'sm' ? 'h-5 gap-1 px-2' : 'h-6 gap-1.5 px-2.5',
        variant === 'solid' && styles.solid,
        variant === 'subtle' && styles.subtle,
        variant === 'outline' && cn('border bg-transparent', styles.outline),
        className,
      )}
      {...rest}
    >
      {icon}
      <Text variant="caption" weight="semibold" tone={textTone} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { HapticKind } from '../hooks/useHaptics';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { PressableScale, type PressableScaleProps } from './PressableScale';
import { Spinner } from './Spinner';

export type IconButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive';
export type IconButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<IconButtonVariant, string> = {
  primary: tw.primary,
  secondary: tw.secondary,
  outline: cn('border', tw.border, 'bg-transparent'),
  ghost: 'bg-transparent',
  destructive: tw.destructive,
};

const SIZES: Record<IconButtonSize, { readonly box: string; readonly px: number }> = {
  sm: { box: 'h-9 w-9 rounded-md', px: 36 },
  md: { box: 'h-11 w-11 rounded-lg', px: 44 },
  lg: { box: 'h-13 w-13 rounded-xl', px: 52 },
};

const MIN_TARGET = 44;

export interface IconButtonProps extends Omit<
  PressableScaleProps,
  'children' | 'haptic' | 'accessibilityLabel'
> {
  readonly icon: ReactNode;
  /** Required: an icon alone says nothing to a screen reader. */
  readonly accessibilityLabel: string;
  readonly variant?: IconButtonVariant;
  readonly size?: IconButtonSize;
  readonly loading?: boolean;
  readonly haptic?: HapticKind | undefined;
  /** Pill shape instead of rounded square. */
  readonly round?: boolean;
}

/** A square (or round) tappable icon with a guaranteed 44pt target. */
export function IconButton({
  icon,
  accessibilityLabel,
  variant = 'ghost',
  size = 'md',
  loading = false,
  disabled = false,
  haptic = 'light',
  round = false,
  className,
  hitSlop,
  ...rest
}: IconButtonProps) {
  const sizing = SIZES[size];
  const inactive = disabled || loading;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      haptic={haptic}
      scaleTo={0.9}
      hitSlop={hitSlop ?? (sizing.px < MIN_TARGET ? (MIN_TARGET - sizing.px) / 2 : undefined)}
      containerStyle={{ alignSelf: 'flex-start' }}
      className={cn(
        'items-center justify-center',
        sizing.box,
        VARIANTS[variant],
        round && 'rounded-full',
        disabled && 'opacity-50',
        className,
      )}
      {...rest}
    >
      {loading ? (
        <Spinner
          size="sm"
          tone={variant === 'primary' || variant === 'destructive' ? 'onPrimary' : 'primary'}
        />
      ) : (
        <View pointerEvents="none">{icon}</View>
      )}
    </PressableScale>
  );
}

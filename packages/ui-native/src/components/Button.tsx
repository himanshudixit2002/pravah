import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import type { HapticKind } from '../hooks/useHaptics';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { controlHeight, controlHeightClass, touchSlop } from '../theme/sizes';
import { PressableScale, type PressableScaleProps } from './PressableScale';
import { Spinner, type SpinnerTone } from './Spinner';
import { Text, type TextTone } from './Text';

export type ButtonVariant =
  'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'accent' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface VariantStyle {
  readonly container: string;
  readonly text: TextTone;
  readonly spinner: SpinnerTone;
}

const VARIANTS: Record<ButtonVariant, VariantStyle> = {
  primary: { container: tw.primary, text: 'onPrimary', spinner: 'onPrimary' },
  secondary: { container: tw.secondary, text: 'default', spinner: 'primary' },
  outline: {
    container: cn('border', tw.border, 'bg-transparent'),
    text: 'default',
    spinner: 'primary',
  },
  ghost: { container: 'bg-transparent', text: 'primary', spinner: 'primary' },
  destructive: { container: tw.destructive, text: 'onPrimary', spinner: 'onPrimary' },
  accent: { container: tw.accent, text: 'default', spinner: 'primary' },
  link: { container: 'bg-transparent px-0', text: 'primary', spinner: 'primary' },
};

const SIZES: Record<
  ButtonSize,
  { readonly container: string; readonly text: 'label' | 'body' | 'h4'; readonly height: number }
> = {
  sm: {
    container: cn(controlHeightClass.sm, 'gap-1.5 rounded-md px-3'),
    text: 'label',
    height: controlHeight.sm,
  },
  md: {
    container: cn(controlHeightClass.md, 'gap-2 rounded-lg px-4'),
    text: 'body',
    height: controlHeight.md,
  },
  lg: {
    container: cn(controlHeightClass.lg, 'gap-2 rounded-xl px-5'),
    text: 'h4',
    height: controlHeight.lg,
  },
};

export interface ButtonProps extends Omit<
  PressableScaleProps,
  'children' | 'haptic' | 'accessibilityRole'
> {
  readonly label: string;
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly loading?: boolean;
  readonly fullWidth?: boolean;
  readonly leftIcon?: ReactNode;
  readonly rightIcon?: ReactNode;
  /** Haptic on press-in. Default `light`; destructive buttons default to `medium`. */
  readonly haptic?: HapticKind | undefined;
  /** Shown to screen readers while loading. Default "Loading". */
  readonly loadingLabel?: string;
  readonly containerStyle?: StyleProp<ViewStyle> | undefined;
}

/**
 * The primary call to action. States: default, pressed (scale + haptic), disabled, loading
 * (spinner replaces the label but keeps the width so layouts never jump).
 */
export function Button({
  label,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  fullWidth = false,
  leftIcon,
  rightIcon,
  haptic,
  loadingLabel = 'Loading',
  className,
  containerStyle,
  accessibilityLabel,
  hitSlop,
  ...rest
}: ButtonProps) {
  const styles = VARIANTS[variant];
  const sizing = SIZES[size];
  const inactive = disabled || loading;
  const slop = hitSlop ?? touchSlop(sizing.height);

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      haptic={haptic ?? (variant === 'destructive' ? 'medium' : 'light')}
      hitSlop={slop}
      containerStyle={[
        fullWidth ? { alignSelf: 'stretch' } : { alignSelf: 'flex-start' },
        containerStyle,
      ]}
      className={cn(
        'flex-row items-center justify-center',
        sizing.container,
        styles.container,
        fullWidth && 'w-full',
        disabled && 'opacity-50',
        className,
      )}
      {...rest}
    >
      <View
        className={cn('flex-row items-center justify-center', sizing.container, 'h-auto px-0')}
        style={{ opacity: loading ? 0 : 1 }}
        accessibilityElementsHidden={loading}
        importantForAccessibility={loading ? 'no-hide-descendants' : 'auto'}
      >
        {leftIcon}
        <Text
          variant={sizing.text}
          tone={styles.text}
          weight="semibold"
          numberOfLines={1}
          className={cn(variant === 'link' && 'underline')}
        >
          {label}
        </Text>
        {rightIcon}
      </View>
      {loading ? (
        <View
          style={{ position: 'absolute', alignItems: 'center', justifyContent: 'center' }}
          pointerEvents="none"
        >
          <Spinner
            size={size === 'lg' ? 'md' : 'sm'}
            tone={styles.spinner}
            accessibilityLabel={loadingLabel}
          />
        </View>
      ) : null}
    </PressableScale>
  );
}

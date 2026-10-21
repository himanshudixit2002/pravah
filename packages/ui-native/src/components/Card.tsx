import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';
import { PressableScale, type PressableScaleProps } from './PressableScale';

export type CardVariant = 'elevated' | 'outline' | 'filled';
export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

const PADDING: Record<CardPadding, string> = {
  none: 'p-0',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-6',
};

const VARIANTS: Record<CardVariant, string> = {
  elevated: cn(tw.card, 'border', tw.border),
  outline: cn('border bg-transparent', tw.border),
  filled: tw.muted,
};

interface CardBaseProps {
  readonly variant?: CardVariant;
  readonly padding?: CardPadding;
  readonly className?: string;
  readonly style?: StyleProp<ViewStyle> | undefined;
  readonly children?: ReactNode;
}

export interface StaticCardProps
  extends CardBaseProps, Omit<ViewProps, 'style' | 'children' | 'className'> {
  readonly onPress?: undefined;
}

export interface PressableCardProps
  extends CardBaseProps, Omit<PressableScaleProps, 'style' | 'children' | 'className' | 'onPress'> {
  readonly onPress: NonNullable<PressableScaleProps['onPress']>;
  readonly containerStyle?: StyleProp<ViewStyle> | undefined;
}

export type CardProps = StaticCardProps | PressableCardProps;

/**
 * Surface for grouped content. With `onPress` it becomes a button with the press-scale
 * treatment; otherwise it is a plain view so screen readers do not announce a dead control.
 */
export function Card(props: CardProps) {
  const { theme } = useTheme();
  const { variant = 'elevated', padding = 'md', className, style, children } = props;
  const base = cn('rounded-2xl', VARIANTS[variant], PADDING[padding], className);
  const shadow = variant === 'elevated' ? theme.shadows.sm : undefined;

  if (props.onPress !== undefined) {
    const { onPress, containerStyle, accessibilityRole, ...rest } = omitCardProps(props);
    return (
      <PressableScale
        accessibilityRole={accessibilityRole ?? 'button'}
        onPress={onPress}
        scaleTo={0.98}
        haptic="light"
        containerStyle={containerStyle}
        className={base}
        style={[shadow, style]}
        {...rest}
      >
        {children}
      </PressableScale>
    );
  }

  const { onPress: _ignored, ...viewProps } = omitCardProps(props);
  return (
    <View className={base} style={[shadow, style]} {...viewProps}>
      {children}
    </View>
  );
}

function omitCardProps<T extends CardProps>(
  props: T,
): Omit<T, 'variant' | 'padding' | 'className' | 'style' | 'children'> {
  const { variant: _v, padding: _p, className: _c, style: _s, children: _ch, ...rest } = props;
  return rest;
}

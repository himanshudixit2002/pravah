import type { Ref } from 'react';
import { Text as RNText, type TextProps as RNTextProps, type TextInstance } from 'react-native';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';

export type TextVariant =
  'display' | 'h1' | 'h2' | 'h3' | 'h4' | 'body' | 'bodySm' | 'label' | 'caption' | 'mono';

export type TextTone =
  | 'default'
  | 'muted'
  | 'primary'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'inverse'
  | 'onPrimary';

export type TextWeight = 'regular' | 'medium' | 'semibold' | 'bold' | 'extrabold';

const VARIANT_CLASSES: Record<TextVariant, string> = {
  display: 'font-display text-4xl font-extrabold',
  h1: 'font-display text-3xl font-bold',
  h2: 'font-display text-2xl font-bold',
  h3: 'font-sans text-xl font-semibold',
  h4: 'font-sans text-lg font-semibold',
  body: 'font-sans text-base',
  bodySm: 'font-sans text-sm',
  label: 'font-sans text-sm font-medium',
  caption: 'font-sans text-xs',
  mono: 'font-mono text-sm',
};

const HEADING_VARIANTS = new Set<TextVariant>(['display', 'h1', 'h2', 'h3', 'h4']);

const TONE_CLASSES: Record<TextTone, string> = {
  default: tw.text,
  muted: tw.textMuted,
  primary: tw.textPrimary,
  accent: tw.textAccent,
  success: tw.textSuccess,
  warning: tw.textWarning,
  danger: tw.textDestructive,
  info: tw.textInfo,
  inverse: 'text-background dark:text-background-dark',
  onPrimary: tw.textOnPrimary,
};

const WEIGHT_CLASSES: Record<TextWeight, string> = {
  regular: 'font-normal',
  medium: 'font-medium',
  semibold: 'font-semibold',
  bold: 'font-bold',
  extrabold: 'font-extrabold',
};

const ALIGN_CLASSES = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
} as const;

export interface TextProps extends RNTextProps {
  readonly variant?: TextVariant;
  readonly tone?: TextTone;
  readonly weight?: TextWeight | undefined;
  readonly align?: keyof typeof ALIGN_CLASSES | undefined;
  readonly ref?: Ref<TextInstance> | undefined;
}

/**
 * Themed text on the token type scale. Headings announce themselves as headers to screen readers;
 * font scaling stays on so people who enlarge system text are respected.
 */
export function Text({
  variant = 'body',
  tone = 'default',
  weight,
  align,
  className,
  accessibilityRole,
  ...rest
}: TextProps) {
  const heading = HEADING_VARIANTS.has(variant);
  return (
    <RNText
      accessibilityRole={accessibilityRole ?? (heading ? 'header' : undefined)}
      allowFontScaling
      className={cn(
        VARIANT_CLASSES[variant],
        TONE_CLASSES[tone],
        weight && WEIGHT_CLASSES[weight],
        align && ALIGN_CLASSES[align],
        className,
      )}
      {...rest}
    />
  );
}

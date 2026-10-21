import type { ReactNode } from 'react';
import { View } from 'react-native';
import { cn } from '../lib/cn';
import { Text } from './Text';

export interface FieldProps {
  readonly label?: string | undefined;
  readonly helperText?: string | undefined;
  readonly errorText?: string | undefined;
  readonly required?: boolean | undefined;
  /** Marker appended to the label when required. Default "*". */
  readonly requiredIndicator?: string | undefined;
  /** Trailing text on the helper row, e.g. a character counter. */
  readonly trailing?: ReactNode;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}

/**
 * Label, control, helper/error row. Error text is a polite live region so screen readers hear
 * validation without the field stealing focus.
 */
export function Field({
  label,
  helperText,
  errorText,
  required,
  requiredIndicator = '*',
  trailing,
  disabled,
  className,
  children,
}: FieldProps) {
  const message = errorText ?? helperText;
  return (
    <View className={cn('gap-1.5', disabled && 'opacity-60', className)}>
      {label ? (
        <Text variant="label" tone="default">
          {label}
          {required ? (
            <Text variant="label" tone="danger">
              {` ${requiredIndicator}`}
            </Text>
          ) : null}
        </Text>
      ) : null}
      {children}
      {message || trailing ? (
        <View className="min-h-4 flex-row items-start justify-between gap-2">
          <Text
            variant="caption"
            tone={errorText ? 'danger' : 'muted'}
            className="flex-1"
            accessibilityLiveRegion={errorText ? 'polite' : 'none'}
          >
            {message ?? ''}
          </Text>
          {trailing}
        </View>
      ) : null}
    </View>
  );
}

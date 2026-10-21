import { useState, type ReactNode, type Ref } from 'react';
import {
  TextInput,
  View,
  type StyleProp,
  type TextInputFocusEvent,
  type TextInputInstance,
  type TextInputProps,
  type TextStyle,
} from 'react-native';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { controlHeightClass } from '../theme/sizes';
import { useTheme } from '../theme/ThemeProvider';
import { Field, type FieldProps } from './Field';

export type InputSize = 'md' | 'lg';

const SIZES: Record<InputSize, string> = {
  md: cn(controlHeightClass.md, 'rounded-lg px-3'),
  lg: cn(controlHeightClass.lg, 'rounded-xl px-4'),
};

export interface InputProps
  extends
    Omit<TextInputProps, 'editable' | 'style' | 'className'>,
    Omit<FieldProps, 'children' | 'trailing' | 'className'> {
  readonly size?: InputSize;
  readonly leftAdornment?: ReactNode;
  readonly rightAdornment?: ReactNode;
  readonly containerClassName?: string | undefined;
  readonly inputClassName?: string | undefined;
  readonly inputStyle?: StyleProp<TextStyle> | undefined;
  /** Extra content on the helper row (e.g. a counter). */
  readonly trailing?: ReactNode;
  readonly ref?: Ref<TextInputInstance> | undefined;
}

/**
 * The text field every other input builds on. States: idle, focused (ring), error, disabled.
 * Placeholder and caret colours come from the theme so both modes stay legible.
 */
export function Input({
  label,
  helperText,
  errorText,
  required,
  requiredIndicator,
  disabled,
  size = 'md',
  leftAdornment,
  rightAdornment,
  containerClassName,
  inputClassName,
  inputStyle,
  trailing,
  onFocus,
  onBlur,
  accessibilityLabel,
  placeholder,
  ...rest
}: InputProps) {
  const { theme } = useTheme();
  const [focused, setFocused] = useState(false);
  const invalid = Boolean(errorText);

  const handleFocus = (event: TextInputFocusEvent) => {
    setFocused(true);
    onFocus?.(event);
  };
  const handleBlur = (event: TextInputFocusEvent) => {
    setFocused(false);
    onBlur?.(event);
  };

  return (
    <Field
      label={label}
      helperText={helperText}
      errorText={errorText}
      required={required}
      requiredIndicator={requiredIndicator}
      disabled={disabled}
      trailing={trailing}
    >
      <View
        className={cn(
          'flex-row items-center gap-2 border',
          tw.card,
          SIZES[size],
          invalid ? tw.borderDestructive : focused ? tw.borderRing : tw.borderInput,
          focused && !invalid && 'border-2',
          containerClassName,
        )}
      >
        {leftAdornment}
        <TextInput
          accessibilityLabel={accessibilityLabel ?? label ?? placeholder}
          accessibilityState={{ disabled: Boolean(disabled) }}
          editable={!disabled}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.mutedForeground}
          selectionColor={theme.colors.primary}
          cursorColor={theme.colors.primary}
          allowFontScaling
          onFocus={handleFocus}
          onBlur={handleBlur}
          className={cn('h-full flex-1 py-0 font-sans text-base', tw.text, inputClassName)}
          style={inputStyle}
          {...rest}
        />
        {rightAdornment}
      </View>
    </Field>
  );
}

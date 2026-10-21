import { useEffect, useRef, useState } from 'react';
import { Pressable, TextInput, View, type TextInputInstance } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useHaptics } from '../hooks/useHaptics';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { cn } from '../lib/cn';
import { otpActiveIndex, otpCells, sanitizeOtp } from '../lib/otp';
import { tw } from '../theme/classes';
import { controlHeightClass, controlWidthClass } from '../theme/sizes';
import { useTheme } from '../theme/ThemeProvider';
import { Field, type FieldProps } from './Field';
import { Text } from './Text';

export interface OtpInputProps extends Omit<FieldProps, 'children' | 'trailing' | 'className'> {
  readonly value: string;
  readonly onChange: (code: string) => void;
  /** Fires once the code reaches `length`. */
  readonly onComplete?: ((code: string) => void) | undefined;
  readonly length?: number;
  readonly autoFocus?: boolean;
  /** Mask digits (e.g. for PINs). */
  readonly secure?: boolean;
  /** Screen-reader label for the hidden field. Default "One-time code". */
  readonly accessibilityLabel?: string;
  readonly className?: string | undefined;
}

/** Cells are lg-control tall (52pt) and md-control wide (44pt): the row clears the touch target. */
const CELL = cn(
  controlHeightClass.lg,
  controlWidthClass.md,
  'items-center justify-center rounded-lg border',
);

/**
 * One hidden `TextInput` (so SMS autofill and paste work) rendered as a row of cells. An error
 * shakes the row unless reduced motion is on, in which case the red border alone carries the state.
 */
export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  autoFocus = false,
  secure = false,
  accessibilityLabel = 'One-time code',
  errorText,
  className,
  disabled,
  ...field
}: OtpInputProps) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const haptics = useHaptics();
  const inputRef = useRef<TextInputInstance | null>(null);
  const [focused, setFocused] = useState(false);
  const shake = useSharedValue(0);
  const invalid = Boolean(errorText);

  useEffect(() => {
    if (!invalid) return;
    haptics.notify('error');
    if (reduced) return;
    shake.set(
      withSequence(
        withTiming(-6, { duration: 50 }),
        withTiming(6, { duration: 50 }),
        withTiming(-4, { duration: 50 }),
        withTiming(4, { duration: 50 }),
        withTiming(0, { duration: 50 }),
      ),
    );
  }, [invalid, reduced, shake, haptics]);

  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));

  const handleChange = (text: string) => {
    const code = sanitizeOtp(text, length);
    onChange(code);
    if (code.length === length) {
      haptics.selection();
      onComplete?.(code);
    }
  };

  const cells = otpCells(value, length);
  const active = otpActiveIndex(value, length);

  return (
    <Field errorText={errorText} disabled={disabled} className={className} {...field}>
      <Pressable accessible={false} onPress={() => inputRef.current?.focus()} disabled={disabled}>
        <Animated.View style={shakeStyle}>
          <View
            className="flex-row justify-between gap-2"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {cells.map((digit, index) => {
              const isActive = focused && index === active;
              return (
                <View
                  key={index}
                  className={cn(
                    CELL,
                    tw.card,
                    invalid
                      ? tw.borderDestructive
                      : isActive
                        ? cn('border-2', tw.borderRing)
                        : tw.borderInput,
                  )}
                >
                  <Text variant="h3" weight="semibold">
                    {secure && digit ? '•' : digit}
                  </Text>
                  {isActive && !digit ? (
                    <View
                      className={cn('absolute h-6 w-0.5 rounded-full', tw.primary)}
                      accessibilityElementsHidden
                    />
                  ) : null}
                </View>
              );
            })}
          </View>
        </Animated.View>
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={handleChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          maxLength={length}
          keyboardType="number-pad"
          inputMode="numeric"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          autoFocus={autoFocus}
          editable={!disabled}
          caretHidden
          secureTextEntry={secure}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={errorText}
          selectionColor="transparent"
          style={{
            position: 'absolute',
            inset: 0,
            opacity: 0.01,
            color: theme.colors.foreground,
          }}
        />
      </Pressable>
    </Field>
  );
}

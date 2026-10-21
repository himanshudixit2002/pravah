import { useEffect } from 'react';
import { TextInput, type StyleProp, type TextStyle } from 'react-native';
import Animated, { useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { formatCounter, type CounterFormat } from '../lib/number-format';
import { easings } from '../theme/motion';

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

export interface AnimatedNumberProps {
  readonly value: number;
  readonly format?: CounterFormat;
  readonly durationMs?: number;
  readonly style?: StyleProp<TextStyle> | undefined;
  readonly accessibilityLabel?: string | undefined;
}

/**
 * Counts from the previous value to the next on the UI thread: a derived string drives the
 * native `text` prop of a non-editable TextInput, so no React re-render happens per frame.
 * Reduced motion jumps straight to the final value.
 */
export function AnimatedNumber({
  value,
  format = {},
  durationMs = 900,
  style,
  accessibilityLabel,
}: AnimatedNumberProps) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(value);
  const formatted = formatCounter(value, format);

  useEffect(() => {
    progress.set(
      reduced ? value : withTiming(value, { duration: durationMs, easing: easings.decelerate }),
    );
  }, [value, durationMs, reduced, progress]);

  const text = useDerivedValue(() => formatCounter(progress.get(), format));

  return (
    <AnimatedTextInput
      editable={false}
      text={text}
      defaultValue={formatted}
      underlineColorAndroid="transparent"
      accessibilityLabel={accessibilityLabel ?? formatted}
      allowFontScaling
      style={[{ padding: 0, margin: 0 }, style]}
    />
  );
}

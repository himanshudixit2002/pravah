import type { ReactNode, Ref } from 'react';
import {
  Pressable,
  type GestureResponderEvent,
  type PressableInstance,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useHaptics, type HapticKind } from '../hooks/useHaptics';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { durations, springs } from '../theme/motion';

export interface PressableScaleProps extends Omit<PressableProps, 'style' | 'children'> {
  /** Scale while pressed. Default 0.97. */
  readonly scaleTo?: number;
  /** Haptic fired on press-in. Default none; buttons opt in. */
  readonly haptic?: HapticKind | undefined;
  /** Styles for the pressable itself (NativeWind `className` also lands here). */
  readonly style?: StyleProp<ViewStyle> | undefined;
  /** Styles for the animated wrapper, e.g. flex or alignment in a row. */
  readonly containerStyle?: StyleProp<ViewStyle> | undefined;
  readonly children?: ReactNode;
  readonly ref?: Ref<PressableInstance> | undefined;
}

/**
 * The one pressable every tappable surface builds on: a spring scale on press (UI thread), a
 * gentle opacity dip instead when the OS asks for reduced motion, and an optional haptic.
 */
export function PressableScale({
  scaleTo = 0.97,
  haptic = 'none',
  style,
  containerStyle,
  children,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}: PressableScaleProps) {
  const reduced = useReducedMotion();
  const haptics = useHaptics();
  const pressed = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => {
    const t = pressed.get();
    return reduced
      ? { opacity: interpolate(t, [0, 1], [1, 0.72]) }
      : { transform: [{ scale: interpolate(t, [0, 1], [1, scaleTo]) }] };
  });

  const handlePressIn = (event: GestureResponderEvent) => {
    pressed.set(
      reduced ? withTiming(1, { duration: durations.fast }) : withSpring(1, springs.stiff),
    );
    haptics.trigger(haptic);
    onPressIn?.(event);
  };

  const handlePressOut = (event: GestureResponderEvent) => {
    pressed.set(
      reduced ? withTiming(0, { duration: durations.fast }) : withSpring(0, springs.snappy),
    );
    onPressOut?.(event);
  };

  return (
    <Animated.View style={[animatedStyle, containerStyle]}>
      <Pressable
        disabled={disabled}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={style}
        {...rest}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

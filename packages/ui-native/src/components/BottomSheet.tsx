import { palette } from '@pravah/design-tokens';
import { useEffect, useMemo, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Modal,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { useHaptics } from '../hooks/useHaptics';
import { useKeyboard } from '../hooks/useKeyboard';
import { CLOSE_SNAP, resolveSnapHeights, resolveSnapTarget } from '../lib/bottom-sheet';
import { clamp } from '../lib/math';
import { cn } from '../lib/cn';
import { withAlpha } from '../lib/color';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';
import { durations, easings, springs } from '../theme/motion';
import { Text } from './Text';

/** stone-950 at 50%: dims both modes without dropping to pure black. */
const BACKDROP = withAlpha(palette.stone[950], 0.5);

export interface BottomSheetProps {
  readonly open: boolean;
  /** Called after the dismiss animation; set `open` to false here. */
  readonly onClose: () => void;
  /** Fractions of the available height (0-1] or pixel heights. Default `[0.5, 0.9]`. */
  readonly snapPoints?: readonly number[];
  readonly initialSnapIndex?: number;
  readonly title?: string | undefined;
  readonly children: ReactNode;
  /** Pinned below the content, above the home indicator. */
  readonly footer?: ReactNode;
  /** Content scrolls; dragging then only works from the handle and title. Default false. */
  readonly scrollable?: boolean;
  /** Lift the sheet above the keyboard. Default true. */
  readonly keyboardAware?: boolean;
  readonly dismissOnBackdropPress?: boolean;
  /** Screen-reader label for the backdrop. Default "Close". */
  readonly closeLabel?: string;
  /** Classes for the content container. */
  readonly className?: string;
  readonly testID?: string | undefined;
}

const TOP_GAP = 12;
const DEFAULT_SNAP_POINTS: readonly number[] = [0.5, 0.9];

/**
 * Gesture-driven sheet without a third-party sheet library: pan to resize or dismiss, snap
 * points chosen from release velocity, backdrop fade derived from position, keyboard aware.
 * Only `translateY` and `opacity` animate.
 */
export function BottomSheet({
  open,
  onClose,
  snapPoints = DEFAULT_SNAP_POINTS,
  initialSnapIndex = 0,
  title,
  children,
  footer,
  scrollable = false,
  keyboardAware = true,
  dismissOnBackdropPress = true,
  closeLabel = 'Close',
  className,
  testID,
}: BottomSheetProps) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = useKeyboard();
  const available = windowHeight - insets.top - TOP_GAP;
  // Keyed by value, not identity, so an inline `snapPoints` array never restarts the open spring.
  const snapKey = snapPoints.join(',');
  const snapHeights = useMemo(
    () => resolveSnapHeights(snapKey.split(',').map(Number), available),
    [snapKey, available],
  );
  const maxHeight = snapHeights[snapHeights.length - 1] ?? available;
  const lowest = snapHeights[0] ?? maxHeight;

  const translateY = useSharedValue(windowHeight);
  const startY = useSharedValue(windowHeight);
  const keyboardLift = useSharedValue(0);

  useEffect(() => {
    if (!open) return;
    const index = clamp(initialSnapIndex, 0, snapHeights.length - 1);
    const target = windowHeight - (snapHeights[index] ?? lowest);
    translateY.set(windowHeight);
    translateY.set(withSpring(target, springs.gentle));
  }, [open, initialSnapIndex, snapHeights, windowHeight, lowest, translateY]);

  useEffect(() => {
    if (open && title) AccessibilityInfo.announceForAccessibility(title);
  }, [open, title]);

  useEffect(() => {
    const lift = keyboardAware ? keyboard.height : 0;
    keyboardLift.set(
      withTiming(lift, {
        duration: keyboard.durationMs || durations.base,
        easing: easings.standard,
      }),
    );
  }, [keyboard.height, keyboard.durationMs, keyboardAware, keyboardLift]);

  const requestClose = () => {
    translateY.set(
      withTiming(
        windowHeight,
        { duration: durations.base, easing: easings.accelerate },
        (finished) => {
          'worklet';
          if (finished) scheduleOnRN(onClose);
        },
      ),
    );
  };

  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    failOffsetX: [-24, 24],
    onActivate: () => {
      'worklet';
      startY.set(translateY.get());
    },
    onUpdate: (event) => {
      'worklet';
      const next = startY.get() + event.translationY;
      translateY.set(clamp(next, windowHeight - maxHeight, windowHeight));
    },
    onDeactivate: (event) => {
      'worklet';
      const visible = windowHeight - translateY.get();
      const target = resolveSnapTarget({
        visibleHeight: visible,
        velocityY: event.velocityY,
        snapHeights,
      });
      if (target === CLOSE_SNAP) {
        translateY.set(
          withTiming(
            windowHeight,
            { duration: durations.base, easing: easings.accelerate },
            (finished) => {
              'worklet';
              if (finished) scheduleOnRN(onClose);
            },
          ),
        );
        return;
      }
      scheduleOnRN(haptics.selection);
      translateY.set(withSpring(windowHeight - (snapHeights[target] ?? lowest), springs.snappy));
    },
  });

  const sheetStyle = useAnimatedStyle(() => {
    const base = translateY.get();
    const lift = Math.min(keyboardLift.get(), Math.max(0, base - insets.top - TOP_GAP));
    return { transform: [{ translateY: base - lift }] };
  });

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      translateY.get(),
      [windowHeight - lowest, windowHeight],
      [1, 0],
      Extrapolation.CLAMP,
    ),
  }));

  const header = (
    <View className="items-center gap-3 px-4 pt-3 pb-2">
      <View className={cn('h-1.5 w-10 rounded-full', tw.divider)} accessibilityElementsHidden />
      {title ? (
        <Text variant="h4" align="center" accessibilityRole="header">
          {title}
        </Text>
      ) : null}
    </View>
  );

  const body = scrollable ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      contentContainerClassName={cn('px-4 pb-4', className)}
      bounces={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View className={cn('flex-1 px-4 pb-4', className)}>{children}</View>
  );

  return (
    <Modal
      visible={open}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={requestClose}
      testID={testID}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Animated.View
          style={[{ position: 'absolute', inset: 0, backgroundColor: BACKDROP }, backdropStyle]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
            disabled={!dismissOnBackdropPress}
            onPress={requestClose}
            style={{ flex: 1 }}
          />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          style={[
            {
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: maxHeight + insets.bottom,
              backgroundColor: theme.colors.card,
              borderTopLeftRadius: theme.radii['3xl'],
              borderTopRightRadius: theme.radii['3xl'],
              paddingBottom: insets.bottom,
              ...theme.shadows.lg,
            },
            sheetStyle,
          ]}
        >
          {scrollable ? (
            <>
              <GestureDetector gesture={pan}>
                <View>{header}</View>
              </GestureDetector>
              {body}
            </>
          ) : (
            <GestureDetector gesture={pan}>
              <View style={{ flex: 1 }}>
                {header}
                {body}
              </View>
            </GestureDetector>
          )}
          {footer ? <View className={cn('border-t px-4 pt-3', tw.border)}>{footer}</View> : null}
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

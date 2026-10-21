import { Canvas, Group, Path, Skia, Text as SkiaText, matchFont } from '@shopify/react-native-skia';
import { useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { PressableScale } from '../components/PressableScale';
import { Text } from '../components/Text';
import { TriangleIcon } from '../icons';
import { useHaptics } from '../hooks/useHaptics';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { boundaryCount, segmentCenterAngle, targetRotation, wedgePath } from '../lib/spin-wheel';
import { toRadians } from '../lib/math';
import { useTheme } from '../theme/ThemeProvider';

export interface SpinWheelSegment {
  readonly label: string;
  readonly color?: string | undefined;
}

export interface SpinWheelProps {
  readonly segments: readonly SpinWheelSegment[];
  /** Server-decided result. The wheel never picks for itself. */
  readonly targetIndex: number | null;
  /** Increment to start a spin towards `targetIndex`; 0 is idle. */
  readonly spinKey: number;
  readonly onSpinEnd: (index: number) => void;
  /** Centre button press; the app requests the outcome then bumps `spinKey`. */
  readonly onSpinPress?: (() => void) | undefined;
  readonly spinLabel?: string;
  /** Shown while the app waits for the server. */
  readonly pending?: boolean;
  readonly disabled?: boolean;
  readonly size?: number;
  readonly durationMs?: number;
  readonly minTurns?: number;
  readonly accessibilityLabel?: string;
  /**
   * Segment label colour. Default `theme.colors.primaryForeground`; set it together with custom
   * segment colours.
   */
  readonly labelColor?: string | undefined;
  /** Builds the screen-reader announcement for a result. */
  readonly resultAnnouncement?: (label: string) => string;
  readonly style?: StyleProp<ViewStyle> | undefined;
}

const TICK_MIN_GAP_MS = 35;
const LABEL_SIZE = 13;

/**
 * Segments drawn once in Skia; the whole canvas rotates (transform only) with a long
 * decelerating curve to the index the server decided. Haptic ticks fire as segment boundaries
 * pass the pointer. Reduced motion shortens the spin to a quick settle.
 */
export function SpinWheel({
  segments,
  targetIndex,
  spinKey,
  onSpinEnd,
  onSpinPress,
  spinLabel = 'Spin',
  pending = false,
  disabled = false,
  size = 280,
  durationMs = 4800,
  minTurns = 5,
  accessibilityLabel = 'Prize wheel',
  labelColor,
  resultAnnouncement = (label) => `Result: ${label}`,
  style,
}: SpinWheelProps) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const haptics = useHaptics();
  const rotation = useSharedValue(0);
  const spinning = useSharedValue(false);
  const lastTick = useRef(0);
  const count = Math.max(1, segments.length);
  const radius = size / 2;

  const font = useMemo(
    () =>
      matchFont({
        fontFamily: Platform.select({ ios: 'Helvetica', default: 'sans-serif' }),
        fontSize: LABEL_SIZE,
        fontWeight: 'bold',
      }),
    [],
  );

  const wedges = useMemo(
    () => segments.map((_, index) => Skia.Path.MakeFromSVGString(wedgePath(index, count, radius))),
    [segments, count, radius],
  );

  const ring = useMemo(() => Skia.Path.Circle(radius, radius, radius - 3), [radius]);
  const palette = [
    theme.colors.primary,
    theme.colors.accent,
    theme.colors.chart3,
    theme.colors.chart4,
  ];

  // A spin starts only when `spinKey` changes; everything else is read at that moment.
  const latest = useRef({
    targetIndex,
    count,
    minTurns,
    durationMs,
    reduced,
    segments,
    onSpinEnd,
    resultAnnouncement,
  });
  useEffect(() => {
    latest.current = {
      targetIndex,
      count,
      minTurns,
      durationMs,
      reduced,
      segments,
      onSpinEnd,
      resultAnnouncement,
    };
  });

  useEffect(() => {
    if (spinKey === 0) return;
    const snapshot = latest.current;
    const index = snapshot.targetIndex;
    if (index === null || index < 0 || index >= snapshot.count) return;
    const target = targetRotation({
      segmentCount: snapshot.count,
      targetIndex: index,
      currentRotation: rotation.get(),
      minTurns: snapshot.reduced ? 0 : snapshot.minTurns,
    });
    const finish = (landed: number) => {
      haptics.notify('success');
      const label = snapshot.segments[landed]?.label ?? '';
      AccessibilityInfo.announceForAccessibility(snapshot.resultAnnouncement(label));
      snapshot.onSpinEnd(landed);
    };
    spinning.set(true);
    rotation.set(
      withTiming(
        target,
        {
          duration: snapshot.reduced ? 600 : snapshot.durationMs,
          easing: Easing.bezier(0.12, 0, 0.08, 1),
        },
        (finished) => {
          'worklet';
          spinning.set(false);
          if (finished) scheduleOnRN(finish, index);
        },
      ),
    );
  }, [spinKey, rotation, spinning, haptics]);

  const tick = () => {
    const now = Date.now();
    if (now - lastTick.current < TICK_MIN_GAP_MS) return;
    lastTick.current = now;
    haptics.selection();
  };

  useAnimatedReaction(
    () => (spinning.get() ? boundaryCount(rotation.get(), count) : -1),
    (current, previous) => {
      if (previous !== null && previous !== -1 && current !== -1 && current !== previous)
        scheduleOnRN(tick);
    },
  );

  const wheelStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.get()}deg` }] }));
  const labelRadius = radius * 0.58;

  return (
    <View style={[{ width: size, height: size + 16, alignItems: 'center' }, style]}>
      <View style={{ zIndex: 2, marginBottom: -10 }} accessibilityElementsHidden>
        <TriangleIcon size={22} color={theme.colors.foreground} direction="down" />
      </View>
      <View
        accessibilityRole="image"
        accessibilityLabel={`${accessibilityLabel}: ${segments.map((s) => s.label).join(', ')}`}
        style={{ width: size, height: size }}
      >
        <Animated.View
          style={[
            {
              width: size,
              height: size,
              borderRadius: radius,
              overflow: 'hidden',
              ...theme.shadows.lg,
            },
            wheelStyle,
          ]}
        >
          <Canvas style={{ width: size, height: size }}>
            {wedges.map((wedge, index) =>
              wedge ? (
                <Path
                  key={index}
                  path={wedge}
                  color={
                    segments[index]?.color ??
                    palette[index % palette.length] ??
                    theme.colors.primary
                  }
                />
              ) : null,
            )}
            {segments.map((segment, index) => (
              <Group
                key={`label-${index}`}
                transform={[{ rotate: toRadians(segmentCenterAngle(index, count) - 90) }]}
                origin={{ x: radius, y: radius }}
              >
                <SkiaText
                  x={radius + labelRadius - font.getTextWidth(segment.label) / 2}
                  y={radius + LABEL_SIZE / 3}
                  text={segment.label}
                  font={font}
                  color={labelColor ?? theme.colors.primaryForeground}
                />
              </Group>
            ))}
            <Path path={ring} style="stroke" strokeWidth={6} color={theme.colors.card} />
          </Canvas>
        </Animated.View>
        <View
          pointerEvents="box-none"
          style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}
        >
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={spinLabel}
            accessibilityState={{ disabled: disabled || pending, busy: pending }}
            disabled={disabled || pending || onSpinPress === undefined}
            onPress={onSpinPress}
            haptic="medium"
            scaleTo={0.92}
            className="items-center justify-center rounded-full"
            style={{
              width: radius * 0.5,
              height: radius * 0.5,
              backgroundColor: theme.colors.card,
              borderWidth: 4,
              borderColor: theme.colors.background,
              ...theme.shadows.md,
            }}
          >
            <Text
              variant="label"
              weight="bold"
              tone={disabled ? 'muted' : 'primary'}
              allowFontScaling={false}
            >
              {spinLabel}
            </Text>
          </PressableScale>
        </View>
      </View>
    </View>
  );
}

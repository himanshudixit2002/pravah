import {
  Canvas,
  Group,
  LinearGradient,
  Path,
  RoundedRect,
  Skia,
  vec,
  type SkPath,
  type SkPathBuilder,
} from '@shopify/react-native-skia';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Button } from '../components/Button';
import { Text } from '../components/Text';
import { useHaptics } from '../hooks/useHaptics';
import { useReducedMotion } from '../hooks/useReducedMotion';
import {
  DEFAULT_REVEAL_THRESHOLD,
  createScratchGrid,
  isRevealThresholdReached,
  markScratch,
  scratchedFraction,
  type ScratchGrid,
} from '../lib/scratch';
import { useTheme } from '../theme/ThemeProvider';
import { durations, easings } from '../theme/motion';

export interface ScratchCardProps {
  readonly width: number;
  readonly height: number;
  /** The prize underneath. */
  readonly children: ReactNode;
  /** Top-left to bottom-right gradient of the foil. Defaults to the brand colours. */
  readonly coverColors?: readonly [string, string] | undefined;
  readonly brushRadius?: number;
  /** Fraction of the card to scratch before it auto-reveals. Default 0.55. */
  readonly threshold?: number;
  /** Controlled reveal; omit to let the card manage it. */
  readonly revealed?: boolean | undefined;
  readonly onReveal?: (() => void) | undefined;
  readonly onProgress?: ((fraction: number) => void) | undefined;
  readonly hintLabel?: string;
  /**
   * Colour of `hintLabel` over the foil. Default `theme.colors.primaryForeground`; set it
   * together with custom `coverColors`.
   */
  readonly hintColor?: string | undefined;
  /** Accessible alternative to scratching. */
  readonly revealLabel?: string;
  readonly accessibilityLabel?: string;
  readonly disabled?: boolean;
  readonly radius?: number;
  readonly style?: StyleProp<ViewStyle> | undefined;
}

/**
 * A foil layer in a Skia canvas erased by the finger (stroke with `clear` blend inside a layer).
 * Coverage is tracked on a coarse grid; crossing the threshold fades the rest away. A "Reveal"
 * button offers the same outcome without a drag gesture, for switch and screen-reader users.
 */
export function ScratchCard({
  width,
  height,
  children,
  coverColors,
  brushRadius = 22,
  threshold = DEFAULT_REVEAL_THRESHOLD,
  revealed,
  onReveal,
  onProgress,
  hintLabel = 'Scratch to reveal',
  hintColor,
  revealLabel = 'Reveal',
  accessibilityLabel = 'Scratch card',
  disabled = false,
  radius = 20,
  style,
}: ScratchCardProps) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const haptics = useHaptics();
  const builder = useRef<SkPathBuilder | null>(null);
  const grid = useRef<ScratchGrid | null>(null);
  const [path, setPath] = useState<SkPath | null>(null);
  const [internalRevealed, setInternalRevealed] = useState(false);
  const [started, setStarted] = useState(false);
  const isRevealed = revealed ?? internalRevealed;
  const cover = useSharedValue(1);
  const colors = coverColors ?? [theme.colors.accent, theme.colors.primary];

  useEffect(() => {
    cover.set(
      withTiming(isRevealed ? 0 : 1, {
        duration: reduced ? durations.fast : durations.slow,
        easing: easings.standard,
      }),
    );
  }, [isRevealed, cover, reduced]);

  const coverStyle = useAnimatedStyle(() => ({ opacity: cover.get() }));

  const reveal = () => {
    if (isRevealed) return;
    haptics.notify('success');
    if (revealed === undefined) setInternalRevealed(true);
    onReveal?.();
  };

  const scratchAt = (x: number, y: number, begin: boolean) => {
    const strokes = (builder.current ??= Skia.PathBuilder.Make());
    const coverage = (grid.current ??= createScratchGrid());
    if (begin) strokes.moveTo(x, y);
    else strokes.lineTo(x, y);
    setPath(strokes.build());
    markScratch(coverage, x, y, width, height, brushRadius);
    const fraction = scratchedFraction(coverage);
    onProgress?.(fraction);
    if (isRevealThresholdReached(fraction, threshold)) reveal();
  };

  const pan = usePanGesture({
    enabled: !disabled && !isRevealed,
    runOnJS: true,
    minDistance: 0,
    onActivate: (event) => {
      setStarted(true);
      haptics.impact('light');
      scratchAt(event.x, event.y, true);
    },
    onUpdate: (event) => scratchAt(event.x, event.y, false),
  });

  return (
    <View style={[{ width, alignItems: 'center', gap: 12 }, style]}>
      <View
        accessible
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={isRevealed ? undefined : hintLabel}
        accessibilityState={{ disabled, expanded: isRevealed }}
        style={{ width, height, borderRadius: radius, overflow: 'hidden' }}
      >
        <View style={{ position: 'absolute', inset: 0 }} accessibilityElementsHidden={!isRevealed}>
          {children}
        </View>
        <GestureDetector gesture={pan}>
          <Animated.View
            style={[{ position: 'absolute', inset: 0 }, coverStyle]}
            pointerEvents={isRevealed ? 'none' : 'auto'}
          >
            <Canvas style={{ width, height }}>
              <Group layer>
                <RoundedRect x={0} y={0} width={width} height={height} r={radius}>
                  <LinearGradient
                    start={vec(0, 0)}
                    end={vec(width, height)}
                    colors={[colors[0], colors[1]]}
                  />
                </RoundedRect>
                {path ? (
                  <Path
                    path={path}
                    style="stroke"
                    strokeWidth={brushRadius * 2}
                    strokeCap="round"
                    strokeJoin="round"
                    color="black"
                    blendMode="clear"
                  />
                ) : null}
              </Group>
            </Canvas>
            {started ? null : (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  inset: 0,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text
                  variant="label"
                  weight="semibold"
                  style={{ color: hintColor ?? theme.colors.primaryForeground, letterSpacing: 1 }}
                >
                  {hintLabel}
                </Text>
              </View>
            )}
          </Animated.View>
        </GestureDetector>
      </View>
      {isRevealed ? null : (
        <Button
          variant="outline"
          size="sm"
          label={revealLabel}
          onPress={reveal}
          disabled={disabled}
        />
      )}
    </View>
  );
}

import { SeededRandomnessSource } from '@pravah/kernel';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { generateConfettiParticles, particleFrame, type ConfettiParticle } from '../lib/confetti';
import { useTheme } from '../theme/ThemeProvider';
import { durations } from '../theme/motion';

export interface ConfettiBurstProps {
  /** Increment to fire a burst; 0 renders nothing. */
  readonly burstKey: number;
  readonly count?: number;
  readonly colors?: readonly string[] | undefined;
  readonly durationMs?: number;
  /** Launch point relative to the container's top-left. Default horizontal centre, 40% down. */
  readonly origin?: { readonly x: number; readonly y: number } | undefined;
  /** Seed for the deterministic particle layout. */
  readonly seed?: number;
  readonly onFinished?: (() => void) | undefined;
  readonly style?: StyleProp<ViewStyle> | undefined;
}

const DEFAULT_DURATION = 1800;

/**
 * Celebration confetti from plain animated views: each particle is a ballistic curve evaluated
 * on the UI thread (transform + opacity only). Deterministic per seed, skipped entirely under
 * reduced motion (`onFinished` still fires so flows continue).
 */
export function ConfettiBurst({
  burstKey,
  count = 28,
  colors,
  durationMs = DEFAULT_DURATION,
  origin,
  seed = 7,
  onFinished,
  style,
}: ConfettiBurstProps) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const [finishedKey, setFinishedKey] = useState(0);
  const progress = useSharedValue(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const palette = colors ?? [
    theme.colors.accent,
    theme.colors.primary,
    theme.colors.chart3,
    theme.colors.chart4,
  ];
  const active = burstKey > 0 && finishedKey !== burstKey;
  const onFinishedRef = useRef(onFinished);
  useEffect(() => {
    onFinishedRef.current = onFinished;
  });

  const particles = useMemo(
    () =>
      generateConfettiParticles(new SeededRandomnessSource(seed + burstKey), {
        count,
        colorCount: palette.length,
      }),
    [seed, burstKey, count, palette.length],
  );

  useEffect(() => {
    if (!active) return undefined;
    if (reduced) {
      const handle = setTimeout(() => {
        setFinishedKey(burstKey);
        onFinishedRef.current?.();
      }, durations.fast);
      return () => clearTimeout(handle);
    }
    const finish = () => {
      setFinishedKey(burstKey);
      onFinishedRef.current?.();
    };
    progress.set(0);
    progress.set(
      withTiming(1, { duration: durationMs }, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(finish);
      }),
    );
    return undefined;
  }, [active, burstKey, durationMs, progress, reduced]);

  if (!active || reduced) return null;
  const launch = origin ?? { x: size.width / 2, y: size.height * 0.4 };

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(event) => setSize(event.nativeEvent.layout)}
      style={[{ position: 'absolute', inset: 0, overflow: 'hidden' }, style]}
    >
      {particles.map((particle) => (
        <Particle
          key={particle.id}
          particle={particle}
          progress={progress}
          durationMs={durationMs}
          color={palette[particle.colorIndex] ?? palette[0] ?? theme.colors.accent}
          origin={launch}
        />
      ))}
    </View>
  );
}

function Particle({
  particle,
  progress,
  durationMs,
  color,
  origin,
}: {
  readonly particle: ConfettiParticle;
  readonly progress: SharedValue<number>;
  readonly durationMs: number;
  readonly color: string;
  readonly origin: { readonly x: number; readonly y: number };
}) {
  const animated = useAnimatedStyle(() => {
    const frame = particleFrame(particle, progress.get(), durationMs);
    return {
      opacity: frame.opacity,
      transform: [
        { translateX: origin.x + frame.x },
        { translateY: origin.y + frame.y },
        { rotate: `${frame.rotate}deg` },
        { scale: frame.scale },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          width: particle.size,
          height: particle.shape === 1 ? particle.size * 2 : particle.size,
          borderRadius: particle.shape === 1 ? particle.size / 3 : 2,
          backgroundColor: color,
        },
        animated,
      ]}
    />
  );
}

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeInUp, FadeOut, ZoomIn, ZoomOut } from 'react-native-reanimated';
import { Text } from '../components/Text';
import { useHaptics } from '../hooks/useHaptics';
import {
  buildRevealSchedule,
  shuffleCandidate,
  shuffleIntervalMs,
  type LiveDrawPhase,
} from '../lib/live-draw';
import { durations } from '../theme/motion';
import { ConfettiBurst } from './ConfettiBurst';

export interface LiveDrawRevealProps {
  readonly winnerName: string;
  /** Names cycled during the shuffle; the winner is never shown early. */
  readonly candidateNames?: readonly string[];
  /** Flip to true to run the sequence. */
  readonly start: boolean;
  readonly countdownFrom?: number;
  readonly countdownStepMs?: number;
  readonly shuffleDurationMs?: number;
  readonly onRevealed?: (() => void) | undefined;
  readonly drawingLabel?: string;
  readonly winnerLabel?: string;
  readonly idleLabel?: string;
  /** Shown under the winner's name, e.g. the prize. */
  readonly detail?: ReactNode;
  readonly confetti?: boolean;
  readonly style?: StyleProp<ViewStyle> | undefined;
}

interface RevealState {
  readonly phase: LiveDrawPhase;
  readonly countdown: number;
  readonly shuffleName: string;
  readonly runKey: number;
}

const IDLE: RevealState = { phase: 'idle', countdown: 0, shuffleName: '', runKey: 0 };
const NO_CANDIDATES: readonly string[] = [];

/**
 * The live-draw moment: "3, 2, 1" scale in, names flicker faster and faster, then the winner
 * zooms in with confetti and a success haptic. Every step is a layout animation, so reduced
 * motion collapses it to plain fades.
 */
export function LiveDrawReveal({
  winnerName,
  candidateNames = NO_CANDIDATES,
  start,
  countdownFrom = 3,
  countdownStepMs = 900,
  shuffleDurationMs = 1600,
  onRevealed,
  drawingLabel = 'Drawing the winner',
  winnerLabel = 'Winner',
  idleLabel = 'Waiting for the draw',
  detail,
  confetti = true,
  style,
}: LiveDrawRevealProps) {
  const haptics = useHaptics();
  const [state, setState] = useState<RevealState>(IDLE);
  const [burstKey, setBurstKey] = useState(0);
  // The sequence runs once per `start`; props are read at that moment so re-renders never restart it.
  const latest = useRef({
    countdownFrom,
    countdownStepMs,
    shuffleDurationMs,
    candidateNames,
    winnerName,
    onRevealed,
  });
  useEffect(() => {
    latest.current = {
      countdownFrom,
      countdownStepMs,
      shuffleDurationMs,
      candidateNames,
      winnerName,
      onRevealed,
    };
  });

  useEffect(() => {
    if (!start) return undefined;
    const {
      countdownFrom,
      countdownStepMs,
      shuffleDurationMs,
      candidateNames,
      winnerName,
      onRevealed,
    } = latest.current;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const schedule = buildRevealSchedule({ countdownFrom, countdownStepMs, shuffleDurationMs });
    const runKey = Date.now();
    for (const step of schedule) {
      timers.push(
        setTimeout(() => {
          if (step.phase === 'countdown') {
            haptics.impact('light');
            setState({ phase: 'countdown', countdown: step.value ?? 0, shuffleName: '', runKey });
          } else if (step.phase === 'shuffle') {
            const startedAt = Date.now();
            let tick = 0;
            const next = () => {
              const elapsed = (Date.now() - startedAt) / shuffleDurationMs;
              if (elapsed >= 1) return;
              tick += 1;
              setState({
                phase: 'shuffle',
                countdown: 0,
                shuffleName: shuffleCandidate(candidateNames, winnerName, tick),
                runKey,
              });
              timers.push(setTimeout(next, shuffleIntervalMs(elapsed)));
            };
            next();
          } else {
            haptics.notify('success');
            setState({ phase: 'reveal', countdown: 0, shuffleName: '', runKey });
            setBurstKey((k) => k + 1);
            onRevealed?.();
          }
        }, step.at),
      );
    }
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [start, haptics]);

  const announce =
    state.phase === 'reveal'
      ? `${winnerLabel}: ${winnerName}`
      : state.phase === 'idle'
        ? idleLabel
        : drawingLabel;

  return (
    <View
      accessibilityLiveRegion="assertive"
      accessibilityLabel={announce}
      style={[
        { minHeight: 200, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
        style,
      ]}
    >
      {state.phase === 'idle' ? (
        <Text variant="body" tone="muted" align="center">
          {idleLabel}
        </Text>
      ) : null}
      {state.phase === 'countdown' ? (
        <Animated.View
          key={`count-${state.countdown}`}
          entering={ZoomIn.duration(durations.base)}
          exiting={ZoomOut.duration(durations.fast)}
        >
          <Text
            variant="display"
            tone="primary"
            align="center"
            allowFontScaling={false}
            style={{ fontSize: 96, lineHeight: 104 }}
          >
            {String(state.countdown)}
          </Text>
        </Animated.View>
      ) : null}
      {state.phase === 'shuffle' ? (
        <View className="items-center gap-2">
          <Text variant="caption" tone="muted">
            {drawingLabel}
          </Text>
          <Animated.View
            key={state.shuffleName}
            entering={FadeInUp.duration(90)}
            exiting={FadeOut.duration(60)}
          >
            <Text variant="h2" align="center" numberOfLines={1}>
              {state.shuffleName}
            </Text>
          </Animated.View>
        </View>
      ) : null}
      {state.phase === 'reveal' ? (
        <Animated.View
          entering={ZoomIn.duration(durations.slow).springify().damping(14)}
          style={{ alignItems: 'center', gap: 8 }}
        >
          <Text
            variant="label"
            tone="accent"
            weight="bold"
            style={{ letterSpacing: 2, textTransform: 'uppercase' }}
          >
            {winnerLabel}
          </Text>
          <Text variant="display" align="center" numberOfLines={2}>
            {winnerName}
          </Text>
          {detail}
        </Animated.View>
      ) : null}
      {confetti ? <ConfettiBurst burstKey={burstKey} /> : null}
    </View>
  );
}

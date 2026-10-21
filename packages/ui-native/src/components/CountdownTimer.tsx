import { useEffect, useRef, useState } from 'react';
import { View, type ViewProps } from 'react-native';
import { cn } from '../lib/cn';
import {
  countdownParts,
  formatCountdown,
  msUntilNextSecond,
  pad2,
  toEpochMs,
} from '../lib/countdown';
import { tw } from '../theme/classes';
import { Text, type TextVariant } from './Text';

export interface CountdownLabels {
  readonly days: string;
  readonly hours: string;
  readonly minutes: string;
  readonly seconds: string;
}

const DEFAULT_LABELS: CountdownLabels = {
  days: 'days',
  hours: 'hrs',
  minutes: 'min',
  seconds: 'sec',
};

export interface CountdownTimerProps extends ViewProps {
  readonly target: Date | number | string;
  /** Clock source, injectable for tests. Default `Date.now`. */
  readonly now?: () => number;
  readonly onExpire?: (() => void) | undefined;
  /** `compact` renders "02:03:04"; `segments` renders labelled boxes. */
  readonly variant?: 'compact' | 'segments';
  readonly labels?: Partial<CountdownLabels>;
  readonly textVariant?: TextVariant;
  /** Text shown once expired. Default "Expired". */
  readonly expiredLabel?: string;
  readonly accessibilityLabel?: string | undefined;
  /** Switch to the danger tone below this many ms. Default 1 hour. */
  readonly urgentBelowMs?: number;
}

/** Ticks once a second, aligned to the wall clock, and calls `onExpire` exactly once. */
export function CountdownTimer({
  target,
  now = Date.now,
  onExpire,
  variant = 'compact',
  labels,
  textVariant = 'mono',
  expiredLabel = 'Expired',
  accessibilityLabel,
  urgentBelowMs = 3_600_000,
  className,
  ...rest
}: CountdownTimerProps) {
  const targetMs = toEpochMs(target);
  const [nowMs, setNowMs] = useState(() => now());
  const expiredNotified = useRef(false);
  const parts = countdownParts(targetMs, nowMs);

  useEffect(() => {
    if (parts.expired) return undefined;
    const handle = setTimeout(() => setNowMs(now()), msUntilNextSecond(nowMs));
    return () => clearTimeout(handle);
  }, [nowMs, parts.expired, now]);

  useEffect(() => {
    if (parts.expired && !expiredNotified.current) {
      expiredNotified.current = true;
      onExpire?.();
    }
  }, [parts.expired, onExpire]);

  const words = { ...DEFAULT_LABELS, ...labels };
  const urgent = !parts.expired && parts.totalMs < urgentBelowMs;
  const spoken = parts.expired
    ? expiredLabel
    : `${parts.days > 0 ? `${parts.days} ${words.days} ` : ''}${parts.hours} ${words.hours} ${parts.minutes} ${words.minutes} ${parts.seconds} ${words.seconds}`;

  if (variant === 'segments' && !parts.expired) {
    const segments = [
      ...(parts.days > 0 ? [{ value: String(parts.days), label: words.days }] : []),
      { value: pad2(parts.hours), label: words.hours },
      { value: pad2(parts.minutes), label: words.minutes },
      { value: pad2(parts.seconds), label: words.seconds },
    ];
    return (
      <View
        accessibilityRole="timer"
        accessibilityLabel={accessibilityLabel ? `${accessibilityLabel}, ${spoken}` : spoken}
        className={cn('flex-row gap-2', className)}
        {...rest}
      >
        {segments.map((segment) => (
          <View
            key={segment.label}
            className={cn('min-w-14 items-center rounded-lg px-2 py-1.5', tw.muted)}
          >
            <Text
              variant="h3"
              weight="bold"
              tone={urgent ? 'danger' : 'default'}
              allowFontScaling={false}
            >
              {segment.value}
            </Text>
            <Text variant="caption" tone="muted">
              {segment.label}
            </Text>
          </View>
        ))}
      </View>
    );
  }

  return (
    <View
      accessibilityRole="timer"
      accessibilityLabel={accessibilityLabel ? `${accessibilityLabel}, ${spoken}` : spoken}
      className={cn(className)}
      {...rest}
    >
      <Text
        variant={textVariant}
        weight="semibold"
        tone={parts.expired ? 'muted' : urgent ? 'danger' : 'default'}
      >
        {parts.expired ? expiredLabel : formatCountdown(parts)}
      </Text>
    </View>
  );
}

import { useEffect } from 'react';
import { View, type ViewProps } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { CheckIcon, CloseIcon } from '../icons';
import { cn } from '../lib/cn';
import { useTheme } from '../theme/ThemeProvider';
import { Text } from './Text';

export type TimelineStatus = 'done' | 'active' | 'pending' | 'error';

export interface TimelineItem {
  readonly id: string;
  readonly title: string;
  readonly description?: string | undefined;
  /** Already formatted time label, e.g. "10:42" or "Yesterday". */
  readonly time?: string | undefined;
  readonly status: TimelineStatus;
}

export interface TimelineProps extends ViewProps {
  readonly items: readonly TimelineItem[];
  /** Screen-reader words for each status. */
  readonly statusLabels?: Partial<Record<TimelineStatus, string>>;
}

const DEFAULT_STATUS_LABELS: Record<TimelineStatus, string> = {
  done: 'Completed',
  active: 'In progress',
  pending: 'Pending',
  error: 'Failed',
};

const DOT = 24;

/** Vertical status timeline for orders, deliveries and claims. The active step pulses softly. */
export function Timeline({ items, statusLabels, className, ...rest }: TimelineProps) {
  const labels = { ...DEFAULT_STATUS_LABELS, ...statusLabels };
  return (
    <View accessibilityRole="list" className={cn('gap-0', className)} {...rest}>
      {items.map((item, index) => (
        <TimelineRow
          key={item.id}
          item={item}
          last={index === items.length - 1}
          statusLabel={labels[item.status]}
        />
      ))}
    </View>
  );
}

function TimelineRow({
  item,
  last,
  statusLabel,
}: {
  readonly item: TimelineItem;
  readonly last: boolean;
  readonly statusLabel: string;
}) {
  const { theme } = useTheme();
  const color = {
    done: theme.colors.success,
    active: theme.colors.primary,
    pending: theme.colors.border,
    error: theme.colors.destructive,
  }[item.status];
  const muted = item.status === 'pending';
  return (
    <View
      accessible
      accessibilityLabel={`${item.title}, ${statusLabel}${item.time ? `, ${item.time}` : ''}`}
      className="flex-row gap-3"
    >
      <View className="items-center" style={{ width: DOT }}>
        <View
          className="items-center justify-center rounded-full"
          style={{
            width: DOT,
            height: DOT,
            backgroundColor: muted ? theme.colors.muted : color,
            borderWidth: muted ? 2 : 0,
            borderColor: color,
          }}
        >
          {item.status === 'done' ? (
            <CheckIcon size={11} color={theme.colors.successForeground} />
          ) : null}
          {item.status === 'error' ? (
            <CloseIcon size={9} color={theme.colors.destructiveForeground} />
          ) : null}
          {item.status === 'active' ? (
            <ActivePulse color={color} coreColor={theme.colors.primaryForeground} />
          ) : null}
        </View>
        {last ? null : (
          <View
            className="my-1 w-0.5 flex-1 rounded-full"
            style={{
              backgroundColor: item.status === 'done' ? theme.colors.success : theme.colors.border,
            }}
          />
        )}
      </View>
      <View className={cn('flex-1 gap-0.5', last ? 'pb-0' : 'pb-5')}>
        <View className="flex-row items-baseline justify-between gap-2">
          <Text
            variant="body"
            weight={item.status === 'active' ? 'semibold' : 'regular'}
            tone={muted ? 'muted' : 'default'}
            className="flex-1"
          >
            {item.title}
          </Text>
          {item.time ? (
            <Text variant="caption" tone="muted">
              {item.time}
            </Text>
          ) : null}
        </View>
        {item.description ? (
          <Text variant="bodySm" tone="muted">
            {item.description}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function ActivePulse({
  color,
  coreColor,
}: {
  readonly color: string;
  /** The still centre of the pulse: the foreground token paired with `color`. */
  readonly coreColor: string;
}) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    if (reduced) return undefined;
    progress.set(
      withRepeat(withTiming(1, { duration: 1600, easing: Easing.out(Easing.quad) }), -1, false),
    );
    return () => cancelAnimation(progress);
  }, [progress, reduced]);
  const ring = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 1], [0.5, 0]),
    transform: [{ scale: interpolate(progress.get(), [0, 1], [1, 1.9]) }],
  }));
  return (
    <>
      {reduced ? null : (
        <Animated.View
          style={[
            {
              position: 'absolute',
              width: DOT,
              height: DOT,
              borderRadius: DOT / 2,
              backgroundColor: color,
            },
            ring,
          ]}
        />
      )}
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: coreColor }} />
    </>
  );
}

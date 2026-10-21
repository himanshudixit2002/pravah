import type { ReactNode } from 'react';
import { View } from 'react-native';
import { TriangleIcon } from '../icons';
import { cn } from '../lib/cn';
import type { CounterFormat } from '../lib/number-format';
import { fontStyle } from '../theme/fonts';
import { useTheme } from '../theme/ThemeProvider';
import { AnimatedNumber } from './AnimatedNumber';
import { Card, type CardProps } from './Card';
import { Skeleton } from './Skeleton';
import { Text } from './Text';

export interface KpiCardProps {
  readonly title: string;
  readonly value: number;
  /** Prefix/suffix/grouping for the counter, e.g. `{ prefix: '₹' }`. */
  readonly format?: CounterFormat;
  /** Change versus the previous period as a fraction (0.12 = +12%). */
  readonly delta?: number | undefined;
  /** Text under the delta, e.g. "vs last week". */
  readonly deltaLabel?: string | undefined;
  /** When a drop is good (refunds, costs), invert the colouring. */
  readonly invertDelta?: boolean;
  readonly icon?: ReactNode;
  readonly loading?: boolean;
  readonly onPress?: CardProps['onPress'];
  readonly className?: string;
  readonly accessibilityLabel?: string | undefined;
}

/** Dashboard tile with an animated counter and a signed delta chip. */
export function KpiCard({
  title,
  value,
  format,
  delta,
  deltaLabel,
  invertDelta = false,
  icon,
  loading = false,
  onPress,
  className,
  accessibilityLabel,
}: KpiCardProps) {
  const { theme } = useTheme();
  const up = delta !== undefined && delta >= 0;
  const positive = invertDelta ? !up : up;
  const deltaColor =
    delta === 0
      ? theme.colors.mutedForeground
      : positive
        ? theme.colors.success
        : theme.colors.destructive;
  const deltaText =
    delta === undefined ? null : `${delta > 0 ? '+' : ''}${(delta * 100).toFixed(1)}%`;

  const body = (
    <View className="gap-2">
      <View className="flex-row items-center justify-between gap-2">
        <Text variant="label" tone="muted" numberOfLines={1} className="flex-1">
          {title}
        </Text>
        {icon}
      </View>
      {loading ? (
        <Skeleton height={32} width="60%" />
      ) : (
        <AnimatedNumber
          value={value}
          format={format ?? {}}
          style={{ ...fontStyle('display', '3xl', 'bold'), color: theme.colors.cardForeground }}
        />
      )}
      {deltaText !== null && !loading ? (
        <View className="flex-row items-center gap-1.5">
          <TriangleIcon size={7} color={deltaColor} direction={up ? 'up' : 'down'} />
          <Text variant="caption" weight="semibold" style={{ color: deltaColor }}>
            {deltaText}
          </Text>
          {deltaLabel ? (
            <Text variant="caption" tone="muted">
              {deltaLabel}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  const label =
    accessibilityLabel ??
    `${title}${deltaText ? `, ${deltaText} ${deltaLabel ?? ''}`.trimEnd() : ''}`;
  return onPress ? (
    <Card
      onPress={onPress}
      className={cn('min-w-40', className)}
      accessibilityLabel={label}
      accessibilityState={{ busy: loading }}
    >
      {body}
    </Card>
  ) : (
    <Card
      className={cn('min-w-40', className)}
      accessible
      accessibilityLabel={label}
      accessibilityState={{ busy: loading }}
    >
      {body}
    </Card>
  );
}

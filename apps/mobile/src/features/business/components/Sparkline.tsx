import { FadeIn, useTheme } from '@pravah/ui-native';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export interface SparklineProps {
  /** Values in order (any scale); two or more draw a line. */
  readonly values: readonly number[];
  readonly width?: number;
  readonly height?: number;
  /** Spoken summary of the trend ("Sales rose 12% over 14 days"). */
  readonly accessibilityLabel: string;
  readonly testID?: string | undefined;
}

/**
 * Path points for a sparkline: x spread evenly, y scaled to the height with the minimum at the
 * bottom, a flat series drawn through the middle. Pure, so it is unit-tested.
 */
export function sparklinePath(values: readonly number[], width: number, height: number): string {
  if (values.length < 2) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const stepX = width / (values.length - 1);
  // Keep a 2pt margin so the stroke is not clipped at the extremes.
  const usable = height - 4;
  return values
    .map((value, index) => {
      const x = index * stepX;
      const y = span === 0 ? height / 2 : 2 + usable - ((value - min) / span) * usable;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

/** A small trend line (sales over recent days) that fades in; decorative motion stays off for reduced motion. */
export function Sparkline({
  values,
  width = 120,
  height = 36,
  accessibilityLabel,
  testID,
}: SparklineProps) {
  const { theme } = useTheme();
  const path = sparklinePath(values, width, height);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={{ width, height }}
    >
      {path === '' ? null : (
        <FadeIn>
          <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
            <Path
              d={path}
              stroke={theme.colors.primary}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              fill="none"
            />
          </Svg>
        </FadeIn>
      )}
    </View>
  );
}

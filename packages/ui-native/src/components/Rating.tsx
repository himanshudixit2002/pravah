import { Canvas, FitBox, Group, Path, Skia, rect } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { Pressable, View, type AccessibilityActionEvent, type ViewProps } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useHaptics } from '../hooks/useHaptics';
import { clampRating, ratingFromPosition, ratingValueText, starFill } from '../lib/rating';
import { cn } from '../lib/cn';
import { useTheme } from '../theme/ThemeProvider';
import { Text } from './Text';

const STAR_PATH = 'M12 2.5l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.6l-5.9 3.1 1.2-6.6L2.5 9.5l6.6-.9z';
const STAR_BOX = 24;

export interface RatingProps extends ViewProps {
  readonly value: number;
  /** Omit for read-only display. */
  readonly onChange?: ((value: number) => void) | undefined;
  readonly count?: number;
  readonly size?: number;
  readonly gap?: number;
  readonly allowHalf?: boolean;
  /** Show "4.5" next to the stars. */
  readonly showValue?: boolean;
  readonly accessibilityLabel?: string;
  /** Screen-reader value, "3 of 5" by default; pass a localised formatter. */
  readonly accessibilityValueText?: (current: number, count: number) => string;
  readonly disabled?: boolean;
}

/**
 * Stars drawn in one Skia canvas (so half stars are exact), tappable and draggable when
 * `onChange` is set. Exposed as an adjustable control for screen readers.
 */
export function Rating({
  value,
  onChange,
  count = 5,
  size = 28,
  gap = 6,
  allowHalf = false,
  showValue = false,
  accessibilityLabel = 'Rating',
  accessibilityValueText = ratingValueText,
  disabled = false,
  className,
  ...rest
}: RatingProps) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const star = useMemo(() => Skia.Path.MakeFromSVGString(STAR_PATH), []);
  const width = count * size + (count - 1) * gap;
  const interactive = onChange !== undefined && !disabled;
  const current = clampRating(value, count, true);

  const commit = (next: number) => {
    const snapped = clampRating(next, count, allowHalf);
    if (snapped !== current) {
      haptics.selection();
      onChange?.(snapped);
    }
  };

  const pan = usePanGesture({
    enabled: interactive,
    runOnJS: true,
    activeOffsetX: [-4, 4],
    failOffsetY: [-10, 10],
    onUpdate: (event) => commit(ratingFromPosition(event.x, width, count, allowHalf)),
  });

  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    const step = allowHalf ? 0.5 : 1;
    if (event.nativeEvent.actionName === 'increment') commit(current + step);
    if (event.nativeEvent.actionName === 'decrement') commit(current - step);
  };

  return (
    <View
      accessible
      accessibilityRole={interactive ? 'adjustable' : 'image'}
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{
        min: 0,
        max: count,
        now: current,
        text: accessibilityValueText(current, count),
      }}
      accessibilityActions={
        interactive ? [{ name: 'increment' }, { name: 'decrement' }] : undefined
      }
      onAccessibilityAction={interactive ? onAccessibilityAction : undefined}
      accessibilityState={{ disabled }}
      className={cn('flex-row items-center gap-2', disabled && 'opacity-50', className)}
      {...rest}
    >
      <GestureDetector gesture={pan}>
        <Pressable
          disabled={!interactive}
          onPress={(event) =>
            commit(ratingFromPosition(event.nativeEvent.locationX, width, count, allowHalf))
          }
          hitSlop={8}
        >
          <Canvas style={{ width, height: size }}>
            {star
              ? Array.from({ length: count }, (_, index) => {
                  const x = index * (size + gap);
                  const fill = starFill(index, current);
                  return (
                    <Group key={index}>
                      <FitBox src={rect(0, 0, STAR_BOX, STAR_BOX)} dst={rect(x, 0, size, size)}>
                        <Path path={star} color={theme.colors.border} />
                      </FitBox>
                      {fill > 0 ? (
                        <Group clip={rect(x, 0, size * fill, size)}>
                          <FitBox src={rect(0, 0, STAR_BOX, STAR_BOX)} dst={rect(x, 0, size, size)}>
                            <Path path={star} color={theme.colors.accent} />
                          </FitBox>
                        </Group>
                      ) : null}
                    </Group>
                  );
                })
              : null}
          </Canvas>
        </Pressable>
      </GestureDetector>
      {showValue ? (
        <Text variant="label" tone="muted">
          {current.toFixed(allowHalf ? 1 : 0)}
        </Text>
      ) : null}
    </View>
  );
}

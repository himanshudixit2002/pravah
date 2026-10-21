import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View, type LayoutChangeEvent, type ViewProps } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useHaptics } from '../hooks/useHaptics';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';
import { durations, springs } from '../theme/motion';
import { Badge } from './Badge';
import { Text } from './Text';

export interface TabOption<V extends string = string> {
  readonly value: V;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly badge?: string | number | undefined;
  readonly disabled?: boolean;
}

export interface SegmentedControlProps<V extends string> extends ViewProps {
  readonly options: readonly TabOption<V>[];
  readonly value: V;
  readonly onChange: (value: V) => void;
  readonly size?: 'sm' | 'md';
  readonly accessibilityLabel?: string | undefined;
}

/**
 * Equal-width segments with a sliding pill (translateX only). Use for 2-4 mutually exclusive
 * views; use `Tabs` when labels are long or numerous.
 */
export function SegmentedControl<V extends string>({
  options,
  value,
  onChange,
  size = 'md',
  accessibilityLabel,
  className,
  ...rest
}: SegmentedControlProps<V>) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const haptics = useHaptics();
  const width = useSharedValue(0);
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const position = useSharedValue(index);
  const count = Math.max(1, options.length);

  useEffect(() => {
    position.set(
      reduced ? withTiming(index, { duration: durations.fast }) : withSpring(index, springs.snappy),
    );
  }, [index, position, reduced]);

  const pillStyle = useAnimatedStyle(() => {
    const segment = width.get() / count;
    return { width: segment, transform: [{ translateX: position.get() * segment }] };
  });

  const onLayout = (event: LayoutChangeEvent) => width.set(event.nativeEvent.layout.width - 8);

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      className={cn('flex-row rounded-xl p-1', tw.muted, className)}
      onLayout={onLayout}
      {...rest}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            top: 4,
            bottom: 4,
            left: 4,
            borderRadius: 8,
            backgroundColor: theme.colors.card,
            ...theme.shadows.sm,
          },
          pillStyle,
        ]}
      />
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected, disabled: Boolean(option.disabled) }}
            disabled={option.disabled}
            onPress={() => {
              if (selected) return;
              haptics.selection();
              onChange(option.value);
            }}
            className={cn(
              'flex-1 flex-row items-center justify-center gap-1.5',
              size === 'sm' ? 'h-8' : 'h-10',
              option.disabled && 'opacity-40',
            )}
          >
            {option.icon}
            <Text
              variant={size === 'sm' ? 'caption' : 'label'}
              weight={selected ? 'semibold' : 'medium'}
              tone={selected ? 'default' : 'muted'}
              numberOfLines={1}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface TabsProps<V extends string> extends ViewProps {
  readonly items: readonly TabOption<V>[];
  readonly value: V;
  readonly onChange: (value: V) => void;
  /** Horizontal scrolling for many tabs. Default true. */
  readonly scrollable?: boolean;
  readonly accessibilityLabel?: string | undefined;
}

interface TabLayout {
  readonly x: number;
  readonly width: number;
}

/** Underline tabs. The indicator slides between measured tab positions. */
export function Tabs<V extends string>({
  items,
  value,
  onChange,
  scrollable = true,
  accessibilityLabel,
  className,
  ...rest
}: TabsProps<V>) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const haptics = useHaptics();
  const [layouts, setLayouts] = useState<Partial<Record<V, TabLayout>>>({});
  const x = useSharedValue(0);
  const current = layouts[value];

  useEffect(() => {
    if (!current) return;
    x.set(
      reduced
        ? withTiming(current.x, { duration: durations.fast })
        : withSpring(current.x, springs.snappy),
    );
  }, [current, reduced, x]);

  const indicatorStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));

  const row = (
    <View className="flex-row" accessibilityRole="tablist" accessibilityLabel={accessibilityLabel}>
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <Pressable
            key={item.value}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected, disabled: Boolean(item.disabled) }}
            disabled={item.disabled}
            onLayout={(event) => {
              const { x: left, width } = event.nativeEvent.layout;
              setLayouts((prev) => {
                const existing = prev[item.value];
                if (existing && existing.x === left && existing.width === width) return prev;
                return { ...prev, [item.value]: { x: left, width } };
              });
            }}
            onPress={() => {
              if (selected) return;
              haptics.selection();
              onChange(item.value);
            }}
            className={cn('h-11 flex-row items-center gap-2 px-4', item.disabled && 'opacity-40')}
          >
            {item.icon}
            <Text
              variant="label"
              weight={selected ? 'semibold' : 'medium'}
              tone={selected ? 'primary' : 'muted'}
              numberOfLines={1}
            >
              {item.label}
            </Text>
            {item.badge !== undefined ? (
              <Badge size="sm" tone={selected ? 'primary' : 'neutral'} label={String(item.badge)} />
            ) : null}
          </Pressable>
        );
      })}
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            bottom: 0,
            left: 0,
            height: 2,
            borderRadius: 1,
            backgroundColor: theme.colors.primary,
            width: current?.width ?? 0,
            opacity: current ? 1 : 0,
          },
          indicatorStyle,
        ]}
      />
    </View>
  );

  return (
    <View className={cn('border-b', tw.border, className)} {...rest}>
      {scrollable ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {row}
        </ScrollView>
      ) : (
        row
      )}
    </View>
  );
}

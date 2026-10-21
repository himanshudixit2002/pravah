import { palette } from '@pravah/design-tokens';
import { useEffect, useState } from 'react';
import {
  Pressable,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { CountdownTimer } from '../components/CountdownTimer';
import { Text } from '../components/Text';
import { useHaptics } from '../hooks/useHaptics';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { withAlpha } from '../lib/color';
import { toEpochMs } from '../lib/countdown';
import { useTheme } from '../theme/ThemeProvider';
import { durations, easings } from '../theme/motion';

export type VoucherStatus = 'active' | 'redeemed' | 'expired' | 'locked';

export interface VoucherCardProps {
  readonly brandName: string;
  /** The headline offer, e.g. "₹200 off". */
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly code?: string | undefined;
  readonly expiresAt?: Date | number | string | undefined;
  readonly status?: VoucherStatus;
  /** Localised ribbon text per status (active shows none). */
  readonly statusLabels?: Partial<Record<VoucherStatus, string>>;
  /** Back-face copy. */
  readonly terms?: string | undefined;
  readonly termsTitle?: string;
  readonly flipHint?: string;
  readonly expiresLabel?: string;
  /** Controlled flip state; omit to let the card manage it. */
  readonly flipped?: boolean | undefined;
  readonly onFlip?: ((flipped: boolean) => void) | undefined;
  /** Matches the page background so the ticket notches look cut out. */
  readonly notchColor?: string | undefined;
  readonly accentColor?: string | undefined;
  /**
   * Text and stub colour on the front face. Default `theme.colors.primaryForeground`; set it
   * together with a custom `accentColor`.
   */
  readonly accentForegroundColor?: string | undefined;
  readonly height?: number;
  readonly style?: StyleProp<ViewStyle> | undefined;
  readonly testID?: string | undefined;
}

const DEFAULT_STATUS_LABELS: Record<VoucherStatus, string> = {
  active: '',
  redeemed: 'Redeemed',
  expired: 'Expired',
  locked: 'Locked',
};

const NOTCH = 22;
const STUB_HEIGHT = 56;
const FLIP_MS = 600;
const SHINE_MS = 1100;
/** Specular highlights stay white in both modes: they read as light crossing the surface. */
const HIGHLIGHT = withAlpha(palette.stone[0], 0.12);
const SHINE = palette.stone[0];

/**
 * The signature voucher: a ticket with cut-out notches, a shine that sweeps across on mount and
 * after each flip, a status ribbon, a live expiry countdown and a flip (rotateY with perspective)
 * to the terms on the back. Reduced motion swaps the flip for a crossfade and skips the shine.
 */
export function VoucherCard({
  brandName,
  title,
  subtitle,
  code,
  expiresAt,
  status = 'active',
  statusLabels,
  terms,
  termsTitle = 'Terms',
  flipHint = 'Double tap to flip',
  expiresLabel = 'Expires in',
  flipped,
  onFlip,
  notchColor,
  accentColor,
  accentForegroundColor,
  height = 184,
  style,
  testID,
}: VoucherCardProps) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const haptics = useHaptics();
  const [internalFlipped, setInternalFlipped] = useState(false);
  const isFlipped = flipped ?? internalFlipped;
  const progress = useSharedValue(isFlipped ? 1 : 0);
  const shine = useSharedValue(0);
  const width = useSharedValue(0);
  const labels = { ...DEFAULT_STATUS_LABELS, ...statusLabels };
  const accent =
    accentColor ?? (status === 'active' ? theme.colors.primary : theme.colors.mutedForeground);
  const notch = notchColor ?? theme.colors.background;
  const onBrand = accentForegroundColor ?? theme.colors.primaryForeground;
  const onBrandSoft = withAlpha(onBrand, 0.85);
  const onBrandFaint = withAlpha(onBrand, 0.75);
  const expiryMs = expiresAt === undefined ? null : toEpochMs(expiresAt);

  useEffect(() => {
    progress.set(
      withTiming(isFlipped ? 1 : 0, {
        duration: reduced ? durations.base : FLIP_MS,
        easing: easings.emphasized,
      }),
    );
    if (!reduced) {
      shine.set(0);
      shine.set(
        withDelay(
          isFlipped ? FLIP_MS * 0.6 : 400,
          withTiming(1, { duration: SHINE_MS, easing: easings.standard }),
        ),
      );
    }
  }, [isFlipped, progress, shine, reduced]);

  const frontStyle = useAnimatedStyle(() => {
    const p = progress.get();
    if (reduced) return { opacity: 1 - p };
    return {
      opacity: p < 0.5 ? 1 : 0,
      transform: [{ perspective: 1000 }, { rotateY: `${interpolate(p, [0, 1], [0, 180])}deg` }],
    };
  });
  const backStyle = useAnimatedStyle(() => {
    const p = progress.get();
    if (reduced) return { opacity: p };
    return {
      opacity: p >= 0.5 ? 1 : 0,
      transform: [{ perspective: 1000 }, { rotateY: `${interpolate(p, [0, 1], [180, 360])}deg` }],
    };
  });
  const shineStyle = useAnimatedStyle(() => {
    const w = width.get();
    const s = shine.get();
    return {
      opacity: interpolate(s, [0, 0.2, 0.8, 1], [0, 0.55, 0.55, 0], Extrapolation.CLAMP),
      transform: [{ translateX: interpolate(s, [0, 1], [-w * 0.6, w * 1.2]) }, { skewX: '-20deg' }],
    };
  });

  const toggle = () => {
    const next = !isFlipped;
    haptics.impact('light');
    if (flipped === undefined) setInternalFlipped(next);
    onFlip?.(next);
  };

  const onLayout = (event: LayoutChangeEvent) => width.set(event.nativeEvent.layout.width);
  const ribbon = labels[status];
  const dimmed = status !== 'active';
  const face: ViewStyle = {
    position: 'absolute',
    inset: 0,
    borderRadius: theme.radii['2xl'],
    backgroundColor: accent,
    overflow: 'hidden',
    backfaceVisibility: 'hidden',
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${brandName}, ${title}${subtitle ? `, ${subtitle}` : ''}${ribbon ? `, ${ribbon}` : ''}`}
      accessibilityHint={flipHint}
      accessibilityState={{ expanded: isFlipped }}
      onPress={toggle}
      onLayout={onLayout}
      testID={testID}
      style={[{ height, opacity: dimmed ? 0.85 : 1 }, style]}
    >
      <Animated.View style={[face, theme.shadows.md, frontStyle]}>
        <View
          accessibilityElementsHidden
          style={{
            position: 'absolute',
            right: -40,
            top: -50,
            width: 180,
            height: 180,
            borderRadius: 90,
            backgroundColor: HIGHLIGHT,
          }}
        />
        <View className="flex-1 justify-between p-4" style={{ paddingBottom: STUB_HEIGHT + 12 }}>
          <View className="flex-row items-start justify-between gap-3">
            <Text
              variant="label"
              weight="semibold"
              style={{ color: onBrandSoft }}
              numberOfLines={1}
              className="flex-1"
            >
              {brandName}
            </Text>
            {expiryMs !== null && status === 'active' ? (
              <View className="items-end">
                <Text variant="caption" style={{ color: onBrandFaint }}>
                  {expiresLabel}
                </Text>
                <CountdownTimer target={expiryMs} textVariant="label" />
              </View>
            ) : null}
          </View>
          <View className="gap-0.5">
            <Text
              variant="h1"
              style={{ color: onBrand }}
              numberOfLines={1}
              allowFontScaling={false}
            >
              {title}
            </Text>
            {subtitle ? (
              <Text variant="bodySm" style={{ color: onBrandSoft }} numberOfLines={2}>
                {subtitle}
              </Text>
            ) : null}
          </View>
        </View>
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: STUB_HEIGHT,
            borderTopWidth: 1.5,
            borderStyle: 'dashed',
            borderColor: withAlpha(onBrand, 0.45),
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 20,
          }}
        >
          <Text
            variant="mono"
            weight="bold"
            style={{ color: onBrand, letterSpacing: 2 }}
            selectable
          >
            {code ?? ''}
          </Text>
          <Text variant="caption" style={{ color: onBrandFaint }}>
            {terms ? termsTitle : ''}
          </Text>
        </View>
        <Notches color={notch} bottom={STUB_HEIGHT - NOTCH / 2} />
        {ribbon ? (
          <Ribbon label={ribbon} color={theme.colors.card} textColor={theme.colors.foreground} />
        ) : null}
        {reduced ? null : (
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: 'absolute',
                top: -20,
                bottom: -20,
                width: 70,
                backgroundColor: SHINE,
              },
              shineStyle,
            ]}
          />
        )}
      </Animated.View>

      <Animated.View
        style={[
          face,
          { backgroundColor: theme.colors.card, borderWidth: 1, borderColor: theme.colors.border },
          backStyle,
        ]}
      >
        <View className="flex-1 justify-between p-4">
          <View className="gap-1">
            <Text variant="caption" tone="muted">
              {brandName}
            </Text>
            <Text variant="h4">{termsTitle}</Text>
            <Text variant="bodySm" tone="muted" numberOfLines={5}>
              {terms ?? ''}
            </Text>
          </View>
          <View className="flex-row items-center justify-between">
            <Text variant="mono" weight="bold" selectable>
              {code ?? ''}
            </Text>
            <Text variant="caption" tone="muted">
              {flipHint}
            </Text>
          </View>
        </View>
        <Notches color={notch} bottom={STUB_HEIGHT - NOTCH / 2} />
      </Animated.View>
    </Pressable>
  );
}

function Notches({ color, bottom }: { readonly color: string; readonly bottom: number }) {
  const notch = {
    position: 'absolute',
    bottom,
    width: NOTCH,
    height: NOTCH,
    borderRadius: NOTCH / 2,
    backgroundColor: color,
  } as const;
  return (
    <>
      <View accessibilityElementsHidden style={[notch, { left: -NOTCH / 2 }]} />
      <View accessibilityElementsHidden style={[notch, { right: -NOTCH / 2 }]} />
    </>
  );
}

function Ribbon({
  label,
  color,
  textColor,
}: {
  readonly label: string;
  readonly color: string;
  readonly textColor: string;
}) {
  return (
    <View
      accessibilityElementsHidden
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: 18,
        right: -34,
        width: 140,
        alignItems: 'center',
        paddingVertical: 4,
        backgroundColor: color,
        transform: [{ rotate: '45deg' }],
      }}
    >
      <Text
        variant="caption"
        weight="bold"
        style={{ color: textColor, letterSpacing: 1.5, textTransform: 'uppercase' }}
      >
        {label}
      </Text>
    </View>
  );
}

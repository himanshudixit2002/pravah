import { durations, easings, useReducedMotion, VoucherCard } from '@pravah/ui-native';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { type WalletItem } from '../data/rewards';
import { useVoucherCardCopy } from './voucher-labels';

const CARD_HEIGHT = 184;
const FLIP_MS = 600;

export interface FlippableVoucherProps {
  readonly item: WalletItem;
  readonly subtitle?: string | undefined;
  /** The QR face, rendered once the card is first flipped (it fetches the signed payload). */
  readonly renderBack: (flipBack: () => void) => ReactNode;
  readonly testID?: string | undefined;
}

/**
 * An active voucher: the design system's ticket on the front and the redemption QR on the back
 * (rotateY with perspective, a crossfade under reduced motion). Only transform and opacity move.
 */
export function FlippableVoucher({ item, subtitle, renderBack, testID }: FlippableVoucherProps) {
  const copy = useVoucherCardCopy();
  const reduced = useReducedMotion();
  const [flipped, setFlipped] = useState(false);
  const [backMounted, setBackMounted] = useState(false);
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.set(
      withTiming(flipped ? 1 : 0, {
        duration: reduced ? durations.base : FLIP_MS,
        easing: easings.emphasized,
      }),
    );
  }, [flipped, progress, reduced]);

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

  const flipToQr = () => {
    setBackMounted(true);
    setFlipped(true);
  };
  const flipBack = () => {
    setFlipped(false);
  };

  return (
    <View style={{ height: CARD_HEIGHT }} testID={testID}>
      <Animated.View
        style={[StyleSheet.absoluteFill, frontStyle]}
        pointerEvents={flipped ? 'none' : 'auto'}
        importantForAccessibility={flipped ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={flipped}
      >
        <VoucherCard
          brandName={item.businessName}
          title={item.title}
          subtitle={subtitle ?? item.subtitle ?? undefined}
          code={item.code}
          expiresAt={item.expiresAt ?? undefined}
          status="active"
          statusLabels={copy.statusLabels}
          expiresLabel={copy.expiresLabel}
          flipHint={copy.flipHint}
          termsTitle={copy.termsTitle}
          terms={item.terms ?? undefined}
          flipped={false}
          onFlip={flipToQr}
          height={CARD_HEIGHT}
        />
      </Animated.View>
      <Animated.View
        style={[StyleSheet.absoluteFill, backStyle]}
        pointerEvents={flipped ? 'auto' : 'none'}
        importantForAccessibility={flipped ? 'auto' : 'no-hide-descendants'}
        accessibilityElementsHidden={!flipped}
      >
        {backMounted ? renderBack(flipBack) : null}
      </Animated.View>
    </View>
  );
}

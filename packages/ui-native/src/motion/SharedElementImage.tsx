import Animated, { Keyframe, type SharedTransition } from 'react-native-reanimated';
import type { StyleProp, ViewStyle } from 'react-native';
import { Image, type ImageProps } from '../components/Image';
import { durations } from '../theme/motion';

export interface SharedElementImageProps extends Omit<ImageProps, 'style'> {
  /**
   * Reanimated shared-transition tag. Give the list thumbnail and the detail hero the same tag
   * and the native stack animates between them. expo-router does not expose its own shared
   * element API, so this is the supported path on Expo.
   */
  readonly sharedTransitionTag?: string | undefined;
  readonly sharedTransitionStyle?: SharedTransition | undefined;
  readonly style?: StyleProp<ViewStyle> | undefined;
}

const fadeScaleIn = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.96 }] },
  100: { opacity: 1, transform: [{ scale: 1 }] },
}).duration(durations.base);

/**
 * `Image` wrapped for shared-element navigation. Without a tag it falls back to a short
 * fade-and-scale entrance so detail screens still feel continuous.
 */
export function SharedElementImage({
  sharedTransitionTag,
  sharedTransitionStyle,
  style,
  ...image
}: SharedElementImageProps) {
  const transition =
    sharedTransitionTag === undefined
      ? { entering: fadeScaleIn }
      : {
          sharedTransitionTag,
          ...(sharedTransitionStyle === undefined ? {} : { sharedTransitionStyle }),
        };
  return (
    <Animated.View style={style} {...transition}>
      <Image {...image} />
    </Animated.View>
  );
}

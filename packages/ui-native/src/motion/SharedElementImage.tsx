import Animated, {
  Keyframe,
  getStaticFeatureFlag,
  type SharedTransition,
} from 'react-native-reanimated';
import type { StyleProp, ViewStyle } from 'react-native';
import { Image, type ImageProps } from '../components/Image';
import { shouldUseSharedTransition } from '../lib/shared-element';
import { durations } from '../theme/motion';

export interface SharedElementImageProps extends Omit<ImageProps, 'style'> {
  /**
   * Reanimated shared-transition tag. Give the list thumbnail and the detail hero the same tag
   * and the native stack animates between them, provided the app turns on Reanimated's static
   * `ENABLE_SHARED_ELEMENT_TRANSITIONS` flag (off by default in Reanimated 4; set
   * `"reanimated": { "staticFeatureFlags": { "ENABLE_SHARED_ELEMENT_TRANSITIONS": true } }` in the
   * app's package.json and rebuild the native app). While the flag is off the tag is ignored
   * natively, so this component plays its fade-and-scale entrance instead. expo-router does not
   * expose a shared element API of its own, so this is the supported path on Expo.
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
 * `Image` wrapped for shared-element navigation. Without a tag, or while the app has not enabled
 * Reanimated's shared element transitions, it falls back to a short fade-and-scale entrance so
 * detail screens still feel continuous.
 */
export function SharedElementImage({
  sharedTransitionTag,
  sharedTransitionStyle,
  style,
  ...image
}: SharedElementImageProps) {
  const nativeEnabled = getStaticFeatureFlag('ENABLE_SHARED_ELEMENT_TRANSITIONS');
  const tag = shouldUseSharedTransition(sharedTransitionTag, nativeEnabled)
    ? sharedTransitionTag
    : undefined;
  const transition =
    tag === undefined
      ? { entering: fadeScaleIn }
      : {
          sharedTransitionTag: tag,
          ...(sharedTransitionStyle === undefined ? {} : { sharedTransitionStyle }),
        };
  return (
    <Animated.View style={style} {...transition}>
      <Image {...image} />
    </Animated.View>
  );
}

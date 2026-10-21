import {
  Image as ExpoImage,
  type ImageProps as ExpoImageProps,
  type ImageSource,
} from 'expo-image';
import { useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';

export interface ImageProps extends Omit<ExpoImageProps, 'source' | 'placeholder' | 'style'> {
  readonly source: ImageSource | string | null | undefined;
  /** Blurhash shown while loading; pair with `width`/`height` on the source for best results. */
  readonly blurhash?: string | undefined;
  /** Width / height. Combine with `className="w-full"` for fluid images. */
  readonly aspectRatio?: number | undefined;
  readonly radius?: number;
  /** Rendered when the image fails to load. */
  readonly fallback?: ReactNode;
  readonly className?: string;
  readonly style?: StyleProp<ViewStyle> | undefined;
  /** The alt text. Required so images are never silent for screen readers; use "" for decorative. */
  readonly accessibilityLabel: string;
}

/**
 * expo-image with a blurhash placeholder, a cross-dissolve on load and a fallback slot. The
 * wrapper view carries NativeWind classes; the image fills it.
 */
export function Image({
  source,
  blurhash,
  aspectRatio,
  radius = 12,
  fallback,
  className,
  style,
  accessibilityLabel,
  contentFit = 'cover',
  transition = 250,
  onError,
  ...rest
}: ImageProps) {
  const [failed, setFailed] = useState(false);
  const resolved: ImageSource | null =
    typeof source === 'string' ? { uri: source } : (source ?? null);
  const decorative = accessibilityLabel === '';
  return (
    <View
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : 'image'}
      accessibilityLabel={decorative ? undefined : accessibilityLabel}
      accessibilityElementsHidden={decorative}
      className={cn('overflow-hidden', tw.muted, className)}
      style={[{ borderRadius: radius }, aspectRatio !== undefined ? { aspectRatio } : null, style]}
    >
      {failed || resolved === null ? (
        <View className="flex-1 items-center justify-center">{fallback}</View>
      ) : (
        <ExpoImage
          source={resolved}
          placeholder={blurhash ? { blurhash } : null}
          placeholderContentFit={contentFit}
          contentFit={contentFit}
          transition={transition}
          recyclingKey={resolved.uri ?? null}
          onError={(event) => {
            setFailed(true);
            onError?.(event);
          }}
          accessible={false}
          style={{ width: '100%', height: '100%' }}
          {...rest}
        />
      )}
    </View>
  );
}

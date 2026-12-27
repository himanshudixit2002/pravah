import { cn, Image, tw } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

const SIDE_GUTTER = 16;

/** Swipeable product photos with page dots (one photo or none renders a still image). */
export function ProductGallery({ images, name }: { readonly images: readonly string[]; readonly name: string }) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const size = width - SIDE_GUTTER * 2;
  const onScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setPage(Math.round(event.nativeEvent.contentOffset.x / Math.max(1, size)));
  };
  if (images.length <= 1) {
    return (
      <Image
        source={images[0] ?? null}
        aspectRatio={1}
        className="w-full"
        radius={20}
        accessibilityLabel={t('public.product.photo', { name, n: 1 })}
        fallback={<View className={cn('flex-1', tw.muted)} />}
      />
    );
  }
  return (
    <View className="gap-2" testID="product-gallery">
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        accessibilityLabel={t('public.product.gallery', { n: images.length })}
      >
        {images.map((uri, index) => (
          <Image
            key={uri}
            source={uri}
            radius={20}
            style={{ width: size, height: size }}
            accessibilityLabel={t('public.product.photo', { name, n: index + 1 })}
          />
        ))}
      </ScrollView>
      <View className="flex-row justify-center gap-1.5" accessibilityElementsHidden>
        {images.map((uri, index) => (
          <View
            key={uri}
            className={cn('h-1.5 rounded-full', index === page ? cn('w-4', tw.primary) : cn('w-1.5', tw.muted))}
          />
        ))}
      </View>
    </View>
  );
}

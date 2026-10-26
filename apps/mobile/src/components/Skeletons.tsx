import { Skeleton, SkeletonText } from '@pravah/ui-native';
import { View } from 'react-native';

/** Placeholder rows while a list loads (shimmer comes from the design system). */
export function ListSkeleton({ rows = 6 }: { readonly rows?: number }) {
  return (
    <View
      className="gap-4 py-2"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} className="flex-row items-center gap-3">
          <Skeleton circle={44} />
          <View className="flex-1">
            <SkeletonText lines={2} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Placeholder for a grid of cards (storefronts, vouchers, KPIs). */
export function CardGridSkeleton({ cards = 4 }: { readonly cards?: number }) {
  return (
    <View
      className="flex-row flex-wrap gap-3 py-2"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {Array.from({ length: cards }, (_, index) => (
        <View key={index} className="w-[47%] gap-2">
          <Skeleton height={120} radius={12} />
          <SkeletonText lines={2} />
        </View>
      ))}
    </View>
  );
}

/** Placeholder for a detail screen: hero, title, paragraphs. */
export function DetailSkeleton() {
  return (
    <View
      className="gap-4 py-2"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Skeleton height={200} radius={16} />
      <Skeleton height={28} width="70%" />
      <SkeletonText lines={4} />
    </View>
  );
}

import {
  FlashList,
  type FlashListProps,
  type FlashListRef,
  type ListRenderItem,
} from '@shopify/flash-list';
import type { ReactNode, Ref } from 'react';
import { RefreshControl, View } from 'react-native';
import { cn } from '../lib/cn';
import { useTheme } from '../theme/ThemeProvider';
import { EmptyState, type EmptyStateProps } from './EmptyState';
import { ErrorState, type ErrorStateProps } from './ErrorState';
import { Skeleton } from './Skeleton';
import { Spinner } from './Spinner';

export type ListStatus = 'loading' | 'ready' | 'error';

export interface PullToRefreshListProps<T> extends Omit<
  FlashListProps<T>,
  | 'data'
  | 'renderItem'
  | 'refreshing'
  | 'onRefresh'
  | 'onEndReached'
  | 'ListEmptyComponent'
  | 'ListFooterComponent'
  | 'refreshControl'
> {
  readonly data: readonly T[] | null | undefined;
  readonly renderItem: ListRenderItem<T>;
  /** Initial load state. `loading` with no data shows skeletons; `error` with no data shows the error state. */
  readonly status: ListStatus;
  readonly refreshing?: boolean;
  readonly onRefresh?: (() => void) | undefined;
  /** Called when the end is near and `hasMore` is true and nothing is loading. */
  readonly onEndReached?: (() => void) | undefined;
  readonly hasMore?: boolean;
  readonly loadingMore?: boolean;
  readonly emptyState: Omit<EmptyStateProps, 'fill'>;
  readonly errorState?: Omit<ErrorStateProps, 'fill' | 'onRetry' | 'retrying'> | undefined;
  readonly onRetry?: (() => void) | undefined;
  /** Custom skeleton row; default is a two-line placeholder. */
  readonly renderSkeleton?: ((index: number) => ReactNode) | undefined;
  readonly skeletonCount?: number;
  readonly ref?: Ref<FlashListRef<T>>;
}

function DefaultSkeletonRow() {
  return (
    <View className="flex-row items-center gap-3 px-4 py-3">
      <Skeleton circle={44} />
      <View className="flex-1 gap-2">
        <Skeleton height={14} width="70%" />
        <Skeleton height={12} width="45%" />
      </View>
    </View>
  );
}

/**
 * FlashList with the four list states built in: skeleton while loading, empty, error with retry,
 * and a footer spinner while paging. Pull to refresh uses the native control tinted to the theme.
 */
export function PullToRefreshList<T>({
  data,
  renderItem,
  status,
  refreshing = false,
  onRefresh,
  onEndReached,
  hasMore = false,
  loadingMore = false,
  emptyState,
  errorState,
  onRetry,
  renderSkeleton,
  skeletonCount = 8,
  contentContainerStyle,
  ref,
  ...rest
}: PullToRefreshListProps<T>) {
  const { theme } = useTheme();
  const items = data ?? [];
  const hasData = items.length > 0;

  if (status === 'loading' && !hasData) {
    return (
      <View accessibilityState={{ busy: true }} className="flex-1" style={contentContainerStyle}>
        {Array.from({ length: skeletonCount }, (_, index) => (
          <View key={index}>{renderSkeleton ? renderSkeleton(index) : <DefaultSkeletonRow />}</View>
        ))}
      </View>
    );
  }

  if (status === 'error' && !hasData) {
    return <ErrorState {...errorState} onRetry={onRetry} retrying={refreshing} />;
  }

  return (
    <FlashList<T>
      ref={ref ?? null}
      data={items}
      renderItem={renderItem}
      onEndReached={hasMore && !loadingMore ? onEndReached : undefined}
      onEndReachedThreshold={0.4}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary]}
            progressBackgroundColor={theme.colors.card}
          />
        ) : undefined
      }
      ListEmptyComponent={<EmptyState {...emptyState} />}
      ListFooterComponent={
        loadingMore ? (
          <View className={cn('items-center py-4')}>
            <Spinner size="sm" tone="muted" />
          </View>
        ) : null
      }
      contentContainerStyle={contentContainerStyle}
      keyboardShouldPersistTaps="handled"
      {...rest}
    />
  );
}

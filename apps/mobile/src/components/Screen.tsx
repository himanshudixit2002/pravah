import { EmptyState, ErrorState, SafeScreen, type EmptyStateAction } from '@pravah/ui-native';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshControl, View } from 'react-native';
import { type Edge } from 'react-native-safe-area-context';
import { useErrorMessage } from '../hooks/useErrorMessage';
import { Header } from './Header';
import { ListSkeleton } from './Skeletons';

/** Every data screen is in one of these states; `Screen` renders the non-ready ones consistently. */
export type ScreenState =
  | { readonly status: 'ready' }
  | { readonly status: 'loading'; readonly skeleton?: ReactNode }
  | {
      readonly status: 'empty';
      readonly title: string;
      readonly description?: string | undefined;
      readonly icon?: ReactNode;
      readonly action?: EmptyStateAction | undefined;
    }
  | {
      readonly status: 'error';
      readonly error: unknown;
      readonly onRetry?: (() => void) | undefined;
      readonly retrying?: boolean | undefined;
    };

export interface ScreenProps {
  readonly title?: string | undefined;
  readonly subtitle?: string | undefined;
  readonly onBack?: (() => void) | undefined;
  readonly headerRight?: ReactNode;
  readonly state?: ScreenState;
  /** Tab roots pass `['top']`: the tab bar owns the bottom inset. */
  readonly edges?: readonly Edge[];
  readonly scroll?: boolean;
  /** Pull-to-refresh (scrolling screens). */
  readonly refreshing?: boolean | undefined;
  readonly onRefresh?: (() => void) | undefined;
  readonly testID?: string | undefined;
  readonly children?: ReactNode;
}

function StateBody({ state }: { readonly state: Exclude<ScreenState, { status: 'ready' }> }) {
  const { t } = useTranslation();
  const describeError = useErrorMessage();
  switch (state.status) {
    case 'loading':
      return state.skeleton ?? <ListSkeleton />;
    case 'empty':
      return (
        <EmptyState
          title={state.title}
          description={state.description}
          icon={state.icon}
          action={state.action}
        />
      );
    case 'error': {
      const { message, code } = describeError(state.error);
      return (
        <ErrorState
          title={t('errors.title')}
          description={message}
          code={code}
          onRetry={state.onRetry}
          retryLabel={t('common.retry')}
          retrying={state.retrying ?? false}
        />
      );
    }
  }
}

/**
 * The scaffold every screen uses: safe areas, the large-title header, and the loading (skeleton),
 * empty and error states, so no screen ships without them.
 */
export function Screen({
  title,
  subtitle,
  onBack,
  headerRight,
  state = { status: 'ready' },
  edges = ['top'],
  scroll = true,
  refreshing,
  onRefresh,
  testID,
  children,
}: ScreenProps) {
  const refreshControl =
    onRefresh === undefined ? undefined : (
      <RefreshControl refreshing={refreshing ?? false} onRefresh={onRefresh} />
    );
  return (
    <SafeScreen
      edges={edges}
      scroll={scroll}
      scrollProps={refreshControl === undefined ? undefined : { refreshControl }}
      testID={testID}
    >
      {title ? (
        <Header title={title} subtitle={subtitle} onBack={onBack} right={headerRight} />
      ) : null}
      <View className="flex-1 gap-4 pb-6">
        {state.status === 'ready' ? children : <StateBody state={state} />}
      </View>
    </SafeScreen>
  );
}

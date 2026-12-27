import { EmptyState, ErrorState } from '@pravah/ui-native';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { type ScreenState } from '@/components/Screen';
import { ListSkeleton } from '@/components/Skeletons';
import { useErrorMessage } from '@/hooks/useErrorMessage';

/**
 * The `Screen` states for one block of a screen (a wallet list under its shortcuts, a storefront's
 * reviews), so the rest of the screen stays usable while that block loads, fails or is empty.
 */
export function InlineState({
  state,
  children,
}: {
  readonly state: ScreenState;
  readonly children?: ReactNode;
}) {
  const { t } = useTranslation();
  const describeError = useErrorMessage();
  switch (state.status) {
    case 'ready':
      return children;
    case 'loading':
      return state.skeleton ?? <ListSkeleton rows={3} />;
    case 'empty':
      return (
        <EmptyState
          fill={false}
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
          fill={false}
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

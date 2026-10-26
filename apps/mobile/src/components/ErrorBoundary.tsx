import { ErrorState, SafeScreen } from '@pravah/ui-native';
import { getLocales } from 'expo-localization';
import { type ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { errorCodeOf } from '../lib/errors';
import { detectLocale, resources } from '../lib/i18n';
import { useContainer } from '../providers/ContainerProvider';

/**
 * Route-level error screen (Expo Router `ErrorBoundary` export) for screens and group layouts,
 * which render inside the app's providers: the error is reported and the person can retry.
 */
export function ScreenErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const { t } = useTranslation();
  const { errorReporter } = useContainer();
  useEffect(() => {
    errorReporter.capture(error, { boundary: 'screen' });
  }, [error, errorReporter]);
  return (
    <SafeScreen>
      <ErrorState
        title={t('errorBoundary.title')}
        description={t('errorBoundary.description')}
        code={errorCodeOf(error)}
        onRetry={() => void retry()}
        retryLabel={t('common.retry')}
      />
    </SafeScreen>
  );
}

/**
 * The root layout's error screen. It replaces the layout, and with it every provider, so it reads
 * the catalogs directly for the device language and reports to the console.
 */
export function RootErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const strings = resources[detectLocale(getLocales())].translation;
  useEffect(() => {
    console.error('[pravah] root layout failed', error);
  }, [error]);
  return (
    <SafeAreaProvider>
      <SafeScreen>
        <ErrorState
          title={strings.errorBoundary.title}
          description={strings.errorBoundary.description}
          code={errorCodeOf(error)}
          onRetry={() => void retry()}
          retryLabel={strings.common.retry}
        />
      </SafeScreen>
    </SafeAreaProvider>
  );
}

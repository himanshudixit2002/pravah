import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { QueryClient, focusManager, onlineManager } from '@tanstack/react-query';
import { AppState, type AppStateStatus } from 'react-native';
import { domainErrorOf } from './errors';
import { CACHE_MAX_AGE_MS } from './query-persister';

/** Domain errors that retrying cannot fix: the same request would fail the same way. */
const FINAL_ERROR_CODES = new Set([
  'NOT_FOUND',
  'FORBIDDEN',
  'UNAUTHENTICATED',
  'VALIDATION_FAILED',
  'CONFLICT',
  'LIMIT_EXCEEDED',
  'FEATURE_NOT_IN_PLAN',
  'INVALID_STATE_TRANSITION',
  'DUPLICATE_REQUEST',
]);

const MAX_QUERY_RETRIES = 2;

/** Retries transient failures (network, unexpected) twice; never retries a final domain error. */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_QUERY_RETRIES) return false;
  const domain = domainErrorOf(error);
  return !(domain && FINAL_ERROR_CODES.has(domain.code));
}

/**
 * Defaults for every query: serve the cache first (`offlineFirst` runs the query function once
 * even offline, so a cached answer shows instantly and a failure surfaces as an error state),
 * keep data for a day so the persisted snapshot stays useful, refetch on reconnect and focus.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: CACHE_MAX_AGE_MS,
        networkMode: 'offlineFirst',
        retry: shouldRetryQuery,
        refetchOnReconnect: true,
        refetchOnWindowFocus: true,
      },
      mutations: {
        networkMode: 'online',
        retry: false,
      },
    },
  });
}

/** Online means connected and not known to be cut off from the internet (captive portals). */
export function isOnline(
  state: Pick<NetInfoState, 'isConnected' | 'isInternetReachable'>,
): boolean {
  return state.isConnected !== false && state.isInternetReachable !== false;
}

/** Feeds NetInfo into TanStack Query: paused queries resume when the connection returns. */
export function bindOnlineManager(): void {
  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((state) => {
      setOnline(isOnline(state));
    }),
  );
}

/** React Native has no window focus: an app returning to the foreground counts as focus. */
export function bindFocusManager(): void {
  focusManager.setEventListener((handleFocus) => {
    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      handleFocus(state === 'active');
    });
    return () => {
      subscription.remove();
    };
  });
}

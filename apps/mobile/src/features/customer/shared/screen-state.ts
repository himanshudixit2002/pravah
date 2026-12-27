import { type EmptyStateAction } from '@pravah/ui-native';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { type ScreenState } from '@/components/Screen';

/** The parts of a TanStack query result the mapping reads (plain and infinite queries). */
export interface QueryLike<T> {
  readonly status: 'pending' | 'error' | 'success';
  readonly data: T | undefined;
  readonly error: unknown;
  readonly isRefetching: boolean;
  readonly refetch: () => Promise<unknown>;
}

export interface EmptyCopy {
  readonly title: string;
  readonly description?: string | undefined;
  readonly action?: EmptyStateAction | undefined;
}

export interface ScreenStateOptions<T> {
  /** False while the module behind the data is not wired (default true). */
  readonly available?: boolean;
  /** Shown under "Coming in this build" while unavailable: what the screen will hold. */
  readonly unavailableDescription?: string;
  readonly isEmpty?: (data: T) => boolean;
  readonly empty?: EmptyCopy;
  readonly skeleton?: ReactNode;
}

/**
 * Maps a query onto the shell's `Screen` states: unavailable (module not wired) and empty become
 * empty states, pending a skeleton, failures the translated error with retry.
 */
export function screenStateOf<T>(
  query: QueryLike<T>,
  comingSoonTitle: string,
  options: ScreenStateOptions<T>,
): ScreenState {
  if (options.available === false) {
    return {
      status: 'empty',
      title: comingSoonTitle,
      description: options.unavailableDescription,
    };
  }
  if (query.status === 'pending') {
    return options.skeleton === undefined
      ? { status: 'loading' }
      : { status: 'loading', skeleton: options.skeleton };
  }
  if (query.status === 'error' && query.data === undefined) {
    return {
      status: 'error',
      error: query.error,
      onRetry: () => void query.refetch(),
      retrying: query.isRefetching,
    };
  }
  const data = query.data;
  if (data !== undefined && options.empty !== undefined && options.isEmpty?.(data) === true) {
    return {
      status: 'empty',
      title: options.empty.title,
      description: options.empty.description,
      action: options.empty.action,
    };
  }
  return { status: 'ready' };
}

/** `screenStateOf` with the catalog's "Coming in this build" title. */
export function useScreenStateOf(): <T>(
  query: QueryLike<T>,
  options: ScreenStateOptions<T>,
) => ScreenState {
  const { t } = useTranslation();
  const title = t('common.comingInThisBuild');
  return (query, options) => screenStateOf(query, title, options);
}

import type { ReactNode } from 'react';
import { View, type ViewProps } from 'react-native';
import { cn } from '../lib/cn';
import { Button } from './Button';
import { Text } from './Text';

export interface ErrorStateProps extends ViewProps {
  /** Default "Something went wrong". */
  readonly title?: string;
  readonly description?: string | undefined;
  readonly icon?: ReactNode;
  readonly onRetry?: (() => void) | undefined;
  /** Default "Try again". */
  readonly retryLabel?: string;
  readonly retrying?: boolean;
  /** Stable error code the UI can show for support, e.g. "SALES_NOT_FOUND". */
  readonly code?: string | undefined;
  readonly fill?: boolean;
}

/** Recoverable failure state with a retry. Announced assertively so it is never missed. */
export function ErrorState({
  title = 'Something went wrong',
  description,
  icon,
  onRetry,
  retryLabel = 'Try again',
  retrying = false,
  code,
  fill = true,
  className,
  ...rest
}: ErrorStateProps) {
  return (
    <View
      className={cn('items-center justify-center gap-3 px-8 py-10', fill && 'flex-1', className)}
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      {...rest}
    >
      {icon ? (
        <View className="mb-2 h-16 w-16 items-center justify-center rounded-2xl bg-red-100 dark:bg-red-700/30">
          {icon}
        </View>
      ) : null}
      <Text variant="h3" align="center">
        {title}
      </Text>
      {description ? (
        <Text variant="body" tone="muted" align="center">
          {description}
        </Text>
      ) : null}
      {code ? (
        <Text variant="mono" tone="muted" align="center" selectable>
          {code}
        </Text>
      ) : null}
      {onRetry ? (
        <View className="mt-3">
          <Button label={retryLabel} onPress={onRetry} loading={retrying} variant="secondary" />
        </View>
      ) : null}
    </View>
  );
}

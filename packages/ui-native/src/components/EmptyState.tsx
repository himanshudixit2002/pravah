import type { ReactNode } from 'react';
import { View, type ViewProps } from 'react-native';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { Button, type ButtonProps } from './Button';
import { Text } from './Text';

export interface EmptyStateAction {
  readonly label: string;
  readonly onPress: () => void;
  readonly variant?: ButtonProps['variant'];
}

export interface EmptyStateProps extends ViewProps {
  readonly title: string;
  readonly description?: string | undefined;
  /** An illustration or icon from the app's icon set. */
  readonly icon?: ReactNode;
  readonly action?: EmptyStateAction | undefined;
  readonly secondaryAction?: EmptyStateAction | undefined;
  /** Fill the available height and centre. Default true. */
  readonly fill?: boolean;
}

/** The "nothing here yet" screen state: icon, headline, one line of guidance and a next step. */
export function EmptyState({
  title,
  description,
  icon,
  action,
  secondaryAction,
  fill = true,
  className,
  ...rest
}: EmptyStateProps) {
  return (
    <View
      className={cn('items-center justify-center gap-3 px-8 py-10', fill && 'flex-1', className)}
      accessibilityLiveRegion="polite"
      {...rest}
    >
      {icon ? (
        <View className={cn('mb-2 h-16 w-16 items-center justify-center rounded-2xl', tw.muted)}>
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
      {action || secondaryAction ? (
        <View className="mt-3 items-center gap-2">
          {action ? (
            <Button
              label={action.label}
              onPress={action.onPress}
              variant={action.variant ?? 'primary'}
            />
          ) : null}
          {secondaryAction ? (
            <Button
              label={secondaryAction.label}
              onPress={secondaryAction.onPress}
              variant={secondaryAction.variant ?? 'ghost'}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

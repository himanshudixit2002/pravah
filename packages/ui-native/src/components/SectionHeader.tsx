import type { ReactNode } from 'react';
import { View, type ViewProps } from 'react-native';
import { cn } from '../lib/cn';
import { Button } from './Button';
import { Text } from './Text';

export interface SectionHeaderProps extends ViewProps {
  readonly title: string;
  readonly subtitle?: string | undefined;
  /** Small count shown next to the title. */
  readonly count?: number | undefined;
  readonly actionLabel?: string | undefined;
  readonly onActionPress?: (() => void) | undefined;
  readonly trailing?: ReactNode;
}

/** Title row for a group of content, with an optional count and a link-style action. */
export function SectionHeader({
  title,
  subtitle,
  count,
  actionLabel,
  onActionPress,
  trailing,
  className,
  ...rest
}: SectionHeaderProps) {
  return (
    <View className={cn('flex-row items-end justify-between gap-3 py-2', className)} {...rest}>
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-baseline gap-2">
          <Text variant="h4">{title}</Text>
          {count !== undefined ? (
            <Text variant="label" tone="muted">
              {String(count)}
            </Text>
          ) : null}
        </View>
        {subtitle ? (
          <Text variant="bodySm" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {actionLabel && onActionPress ? (
        <Button
          variant="link"
          size="sm"
          label={actionLabel}
          onPress={onActionPress}
          haptic="selection"
        />
      ) : null}
    </View>
  );
}

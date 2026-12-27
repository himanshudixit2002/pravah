import { type NotificationDto } from '@pravah/notifications';
import { cn, PressableScale, Text, tw } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useRelativeTime } from '../shared/use-formatters';

/** One inbox row: unread dot, title, body and when it arrived. */
export function NotificationRow({
  notification,
  onPress,
}: {
  readonly notification: NotificationDto;
  readonly onPress: () => void;
}) {
  const { t } = useTranslation();
  const relative = useRelativeTime();
  const unread = notification.readAt === null;
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${unread ? `${t('customer.notifications.unread')}, ` : ''}${notification.title}, ${notification.body}`}
      className={cn('flex-row gap-3 border-b py-3', tw.border)}
      testID={`notification-${notification.id}`}
    >
      <View className="w-2.5 pt-1.5">
        {unread ? <View className={cn('h-2.5 w-2.5 rounded-full', tw.primary)} /> : null}
      </View>
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-baseline gap-2">
          <Text variant="body" weight={unread ? 'semibold' : 'regular'} className="flex-1" numberOfLines={2}>
            {notification.title}
          </Text>
          <Text variant="caption" tone="muted">
            {relative(notification.createdAt)}
          </Text>
        </View>
        <Text variant="bodySm" tone="muted" numberOfLines={3}>
          {notification.body}
        </Text>
      </View>
    </PressableScale>
  );
}

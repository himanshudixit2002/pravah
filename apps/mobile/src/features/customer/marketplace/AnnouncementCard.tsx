import { Avatar, Card, Image, Text } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type Announcement } from '../data/marketplace';
import { useRelativeTime } from '../shared/use-formatters';

/** A followed business's post in the feed (or full, on its own screen). */
export function AnnouncementCard({
  announcement,
  onPress,
  full = false,
}: {
  readonly announcement: Announcement;
  readonly onPress?: (() => void) | undefined;
  readonly full?: boolean;
}) {
  const { t } = useTranslation();
  const relative = useRelativeTime();
  const cover = announcement.mediaUrls[0] ?? null;
  const body = (
    <View className="gap-3">
      <View className="flex-row items-center gap-2">
        <Avatar
          name={announcement.businessName}
          source={announcement.businessLogoUrl}
          size="sm"
          shape="rounded"
        />
        <View className="flex-1">
          <Text variant="label" numberOfLines={1}>
            {announcement.businessName}
          </Text>
          <Text variant="caption" tone="muted">
            {relative(announcement.publishedAt)}
          </Text>
        </View>
      </View>
      {cover !== null ? (
        <Image
          source={cover}
          aspectRatio={16 / 9}
          className="w-full"
          radius={12}
          accessibilityLabel={t('customer.following.mediaLabel', { title: announcement.title })}
        />
      ) : null}
      <Text variant="h4">{announcement.title}</Text>
      <Text variant="bodySm" numberOfLines={full ? undefined : 4}>
        {announcement.body}
      </Text>
      {full
        ? announcement.mediaUrls.slice(1).map((uri) => (
            <Image
              key={uri}
              source={uri}
              aspectRatio={16 / 9}
              className="w-full"
              radius={12}
              accessibilityLabel={t('customer.following.mediaLabel', { title: announcement.title })}
            />
          ))
        : null}
    </View>
  );
  return onPress === undefined ? (
    <Card variant="outline" padding="md">
      {body}
    </Card>
  ) : (
    <Card variant="outline" padding="md" onPress={onPress} accessibilityLabel={announcement.title}>
      {body}
    </Card>
  );
}

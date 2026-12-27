import Ionicons from '@expo/vector-icons/Ionicons';
import { Card, Text, useTheme } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

export interface UnavailableNoticeProps {
  /** What the person would do here once the feature is connected. */
  readonly description: string;
  readonly testID?: string | undefined;
}

/**
 * Shown where a business feature depends on a module this build has not connected yet: says so
 * plainly instead of showing invented data or a dead button.
 */
export function UnavailableNotice({ description, testID }: UnavailableNoticeProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  return (
    <Card
      variant="outline"
      padding="md"
      accessible
      accessibilityRole="summary"
      accessibilityLabel={`${t('business.unavailable.title')}. ${description}`}
      testID={testID}
    >
      <View className="flex-row items-start gap-3">
        <Ionicons name="construct-outline" size={22} color={theme.colors.mutedForeground} />
        <View className="flex-1 gap-1">
          <Text variant="label">{t('business.unavailable.title')}</Text>
          <Text variant="bodySm" tone="muted">
            {description}
          </Text>
        </View>
      </View>
    </Card>
  );
}

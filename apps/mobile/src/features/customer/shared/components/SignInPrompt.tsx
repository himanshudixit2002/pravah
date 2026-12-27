import { Button, Card, Text } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/**
 * Shown on public screens where an action needs an account (follow, order, review, claim): says
 * why, and opens the sign-in flow. Visitors keep browsing otherwise.
 */
export function SignInPrompt({
  message,
  testID,
}: {
  readonly message: string;
  readonly testID?: string | undefined;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <Card variant="outline" padding="md" testID={testID}>
      <View className="gap-3">
        <Text variant="bodySm" tone="muted">
          {message}
        </Text>
        <Button
          label={t('common.signIn')}
          variant="secondary"
          onPress={() => {
            router.push('/sign-in');
          }}
        />
      </View>
    </Card>
  );
}

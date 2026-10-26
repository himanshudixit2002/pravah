import { Button } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { PushPermissionCard } from '@/components/NotificationPermissionPrompt';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';
import { useMode } from '@/providers/ModeProvider';

export default function TodayScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { organization, organizations } = useMode();
  return (
    <PlaceholderScreen
      title={organization?.displayName ?? t('placeholders.today.title')}
      description={t('placeholders.today.description')}
      testID="today-screen"
    >
      {organizations.length > 1 ? (
        <Button
          variant="outline"
          label={t('organizations.switch')}
          onPress={() => {
            router.push('/org-switcher');
          }}
        />
      ) : null}
      <PushPermissionCard />
    </PlaceholderScreen>
  );
}

import { Button, EmptyState } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Screen } from '@/components/Screen';

export default function NotFoundScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <Screen testID="not-found-screen">
      <EmptyState title={t('notFound.title')} description={t('notFound.description')} />
      <Button label={t('notFound.goHome')} onPress={() => router.replace('/')} fullWidth />
    </Screen>
  );
}

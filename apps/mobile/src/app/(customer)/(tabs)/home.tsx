import { useTranslation } from 'react-i18next';
import { PushPermissionCard } from '@/components/NotificationPermissionPrompt';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';

/** Home is where rewards show up, so it is the first place the notification prompt appears. */
export default function CustomerHomeScreen() {
  const { t } = useTranslation();
  return (
    <PlaceholderScreen
      title={t('placeholders.customerHome.title')}
      description={t('placeholders.customerHome.description')}
      testID="customer-home-screen"
    >
      <PushPermissionCard />
    </PlaceholderScreen>
  );
}

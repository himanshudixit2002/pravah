import { useTranslation } from 'react-i18next';
import { Screen } from '@/components/Screen';
import { SettingsPanel } from '@/components/SettingsPanel';

export default function ProfileScreen() {
  const { t } = useTranslation();
  return (
    <Screen title={t('tabs.customer.profile')} testID="profile-screen">
      <SettingsPanel />
    </Screen>
  );
}

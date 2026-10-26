import { SectionHeader } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { OrgSwitcher } from '@/components/OrgSwitcher';
import { Screen } from '@/components/Screen';
import { SettingsPanel } from '@/components/SettingsPanel';
import { useMode } from '@/providers/ModeProvider';

export default function MoreScreen() {
  const { t } = useTranslation();
  const { organizations, organization, organizationsStatus, switchMode } = useMode();
  return (
    <Screen title={t('tabs.business.more')} testID="more-screen">
      <View className="gap-2">
        <SectionHeader title={t('organizations.switcherTitle')} />
        <OrgSwitcher
          organizations={organizations}
          activeOrganizationId={organization?.organizationId ?? null}
          status={organizationsStatus}
          onSelect={(organizationId) => void switchMode('business', organizationId)}
        />
      </View>
      <SettingsPanel />
    </Screen>
  );
}

import { Text } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { OrgSwitcher } from '@/components/OrgSwitcher';
import { useMode } from '@/providers/ModeProvider';

/** Sheet for switching the active organization of business mode. */
export default function OrgSwitcherSheet() {
  const { t } = useTranslation();
  const router = useRouter();
  const { organizations, organization, organizationsStatus, switchMode } = useMode();
  return (
    <View className="gap-3 p-4" testID="org-switcher-sheet">
      <Text variant="h3">{t('organizations.switcherTitle')}</Text>
      <OrgSwitcher
        organizations={organizations}
        activeOrganizationId={organization?.organizationId ?? null}
        status={organizationsStatus}
        onSelect={(organizationId) => {
          void switchMode('business', organizationId).then(() => {
            router.back();
          });
        }}
      />
    </View>
  );
}

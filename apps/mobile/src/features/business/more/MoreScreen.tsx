import Ionicons from '@expo/vector-icons/Ionicons';
import { CheckIcon, ListItem, SectionHeader, Spinner, Text, useTheme } from '@pravah/ui-native';
import { type Href, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { OrgSwitcher } from '@/components/OrgSwitcher';
import { Screen } from '@/components/Screen';
import { SettingsPanel } from '@/components/SettingsPanel';
import { useMode } from '@/providers/ModeProvider';
import { useBusinessSession } from '../session/BusinessSession';

interface Link {
  readonly key: 'stock' | 'customers' | 'claims' | 'announcements' | 'inbox' | 'held' | 'cashClose';
  readonly icon: keyof typeof Ionicons.glyphMap;
  readonly href: Href;
}

const LINKS: readonly Link[] = [
  { key: 'stock', icon: 'cube-outline', href: '/manage/stock' },
  { key: 'customers', icon: 'people-outline', href: '/manage/customers' },
  { key: 'claims', icon: 'receipt-outline', href: '/manage/claims' },
  { key: 'announcements', icon: 'megaphone-outline', href: '/manage/announcements' },
  { key: 'inbox', icon: 'notifications-outline', href: '/manage/notifications' },
  { key: 'held', icon: 'albums-outline', href: '/manage/held-carts' },
  { key: 'cashClose', icon: 'wallet-outline', href: '/manage/cash-close' },
];

/**
 * More tab: switch business and branch, reach the screens that have no tab, and the settings
 * (which hold the switch back to customer mode).
 */
export function MoreScreen() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const router = useRouter();
  const { organizations, organizationsStatus, switchMode } = useMode();
  const { organizationId, branches, branch, branchesStatus, selectBranch } = useBusinessSession();
  const openBranches = branches.filter((entry) => entry.isActive);

  return (
    <Screen title={t('tabs.business.more')} testID="more-screen">
      <View className="gap-2">
        <SectionHeader title={t('organizations.switcherTitle')} />
        <OrgSwitcher
          organizations={organizations}
          activeOrganizationId={organizationId}
          status={organizationsStatus}
          onSelect={(id) => void switchMode('business', id)}
        />
      </View>
      <View className="gap-2" testID="branch-switcher">
        <SectionHeader title={t('business.more.branch')} subtitle={t('business.more.branchHelp')} />
        {branchesStatus === 'pending' ? <Spinner accessibilityLabel={t('common.loading')} /> : null}
        {branchesStatus === 'error' ? (
          <Text variant="caption" tone="danger">
            {t('business.more.branchesFailed')}
          </Text>
        ) : null}
        <View accessibilityRole="radiogroup">
          {openBranches.map((entry, index) => {
            const active = entry.id === branch?.id;
            return (
              <ListItem
                key={entry.id}
                title={entry.name}
                subtitle={entry.address.city ?? entry.code}
                selected={active}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                trailing={active ? <CheckIcon color={theme.colors.primary} size={18} /> : null}
                divider={index < openBranches.length - 1}
                onPress={() => void selectBranch(entry.id)}
              />
            );
          })}
        </View>
      </View>
      <View className="gap-2">
        <SectionHeader title={t('business.more.manage')} />
        <View accessibilityRole="list">
          {LINKS.map((link, index) => (
            <ListItem
              key={link.key}
              title={t(`business.more.links.${link.key}`)}
              leading={<Ionicons name={link.icon} size={22} color={theme.colors.primary} />}
              divider={index < LINKS.length - 1}
              onPress={() => {
                router.push(link.href);
              }}
              testID={`more-link-${link.key}`}
            />
          ))}
        </View>
      </View>
      {/* Language, theme, notifications, the customer/business switch and sign-out. */}
      <SettingsPanel />
    </Screen>
  );
}

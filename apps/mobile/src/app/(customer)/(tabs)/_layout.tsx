import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@pravah/ui-native';
import { NativeTabs } from 'expo-router/native-tabs';
import { useTranslation } from 'react-i18next';

/** Customer tabs: Home, Wallet, Scan, Purchases, Profile (native bottom navigation). */
export default function CustomerTabsLayout() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  return (
    <NativeTabs
      backgroundColor={theme.colors.card}
      indicatorColor={theme.colors.secondary}
      iconColor={{ default: theme.colors.mutedForeground, selected: theme.colors.primary }}
      labelStyle={{
        default: { color: theme.colors.mutedForeground },
        selected: { color: theme.colors.primary },
      }}
    >
      <NativeTabs.Trigger name="home">
        <NativeTabs.Trigger.Label>{t('tabs.customer.home')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="home" />}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="wallet">
        <NativeTabs.Trigger.Label>{t('tabs.customer.wallet')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="wallet" />}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="scan">
        <NativeTabs.Trigger.Label>{t('tabs.customer.scan')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="qr-code" />}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="purchases">
        <NativeTabs.Trigger.Label>{t('tabs.customer.purchases')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="receipt" />}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="profile">
        <NativeTabs.Trigger.Label>{t('tabs.customer.profile')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="person-circle" />}
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

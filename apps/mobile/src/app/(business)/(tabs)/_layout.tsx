import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@pravah/ui-native';
import { NativeTabs } from 'expo-router/native-tabs';
import { useTranslation } from 'react-i18next';

/** Business tabs: Today, Billing (POS), Scan, Orders, More (native bottom navigation). */
export default function BusinessTabsLayout() {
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
      <NativeTabs.Trigger name="today">
        <NativeTabs.Trigger.Label>{t('tabs.business.today')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="today" />}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="billing">
        <NativeTabs.Trigger.Label>{t('tabs.business.billing')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="calculator" />}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="scan">
        <NativeTabs.Trigger.Label>{t('tabs.business.scan')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="scan" />}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="orders">
        <NativeTabs.Trigger.Label>{t('tabs.business.orders')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="file-tray-full" />}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="more">
        <NativeTabs.Trigger.Label>{t('tabs.business.more')}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={<NativeTabs.Trigger.VectorIcon family={Ionicons} name="ellipsis-horizontal" />}
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

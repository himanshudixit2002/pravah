import Ionicons from '@expo/vector-icons/Ionicons';
import { Avatar, Badge, Card, ListItem, SectionHeader, Text, useTheme } from '@pravah/ui-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { SettingsPanel } from '@/components/SettingsPanel';
import { maskContact } from '@/lib/mask';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/features/customer/account/use-account';
import { useUnreadCount } from '@/features/customer/notifications/use-notifications';
import { type IconName } from '@/features/customer/shared/components/ShortcutGrid';

interface MenuEntry {
  readonly key: string;
  readonly label: string;
  readonly icon: IconName;
  readonly href: Href;
  readonly badge?: number | undefined;
}

/** The account hub: profile, notifications, everything else the customer owns, then settings. */
export default function ProfileScreen() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const profile = useProfile();
  const unread = useUnreadCount();
  const { section } = useLocalSearchParams<{ section?: string }>();

  // Notification taps reach the tab as `?section=…` (the shell's routeForTarget); open the screen.
  useEffect(() => {
    if (section !== 'notifications' && section !== 'security') return;
    router.setParams({ section: undefined });
    router.push(section === 'notifications' ? '/profile/notifications' : '/profile/sessions');
  }, [router, section]);

  const name = profile.data?.displayName ?? '';
  const contact = session ? maskContact(session.user) : '';
  const unreadCount = unread.data?.count ?? 0;

  const groups: readonly { readonly title: string; readonly items: readonly MenuEntry[] }[] = [
    {
      title: t('customer.profile.activity'),
      items: [
        {
          key: 'notifications',
          label: t('customer.notifications.title'),
          icon: 'notifications-outline',
          href: '/profile/notifications',
          badge: unreadCount,
        },
        { key: 'claims', label: t('customer.wallet.shortcuts.claims'), icon: 'document-text-outline', href: '/wallet/claims' },
        { key: 'draws', label: t('customer.wallet.shortcuts.draws'), icon: 'ticket-outline', href: '/wallet/draws' },
        { key: 'winnings', label: t('customer.wallet.shortcuts.winnings'), icon: 'trophy-outline', href: '/wallet/winnings' },
        { key: 'loyalty', label: t('customer.wallet.shortcuts.loyalty'), icon: 'star-outline', href: '/wallet/loyalty' },
        { key: 'following', label: t('customer.following.title'), icon: 'heart-outline', href: '/home/following' },
        { key: 'reviews', label: t('customer.reviews.mineTitle'), icon: 'chatbubble-ellipses-outline', href: '/profile/reviews' },
      ],
    },
    {
      title: t('customer.profile.account'),
      items: [
        { key: 'linked', label: t('customer.linked.title'), icon: 'link-outline', href: '/profile/linked-businesses' },
        { key: 'sessions', label: t('customer.sessions.title'), icon: 'phone-portrait-outline', href: '/profile/sessions' },
        { key: 'privacy', label: t('customer.privacy.title'), icon: 'shield-checkmark-outline', href: '/profile/privacy' },
      ],
    },
  ];

  return (
    <Screen title={t('tabs.customer.profile')} testID="profile-screen">
      <Card
        variant="outline"
        padding="md"
        onPress={() => {
          router.push('/profile/edit');
        }}
        accessibilityLabel={t('customer.profile.editTitle')}
        testID="profile-card"
      >
        <View className="flex-row items-center gap-3">
          <Avatar name={name === '' ? contact : name} size="lg" />
          <View className="flex-1 gap-0.5">
            <Text variant="h4" numberOfLines={1}>
              {name === '' ? t('customer.profile.addName') : name}
            </Text>
            <Text variant="bodySm" tone="muted">
              {contact}
            </Text>
          </View>
          <Ionicons name="create-outline" size={20} color={theme.colors.mutedForeground} />
        </View>
      </Card>

      {groups.map((group) => (
        <View key={group.title} className="gap-1">
          <SectionHeader title={group.title} />
          {group.items.map((item) => (
            <ListItem
              key={item.key}
              title={item.label}
              leading={<Ionicons name={item.icon} size={22} color={theme.colors.primary} />}
              trailing={
                item.badge !== undefined && item.badge > 0 ? (
                  <Badge label={String(item.badge)} tone="primary" variant="solid" size="sm" />
                ) : undefined
              }
              chevron
              onPress={() => {
                router.push(item.href);
              }}
              divider
              testID={`profile-${item.key}`}
            />
          ))}
        </View>
      ))}

      <SettingsPanel />
    </Screen>
  );
}

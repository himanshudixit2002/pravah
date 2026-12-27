import { Button } from '@pravah/ui-native';
import { useQueryClient } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/providers/AuthProvider';
import { useMode } from '@/providers/ModeProvider';
import { customerKeys } from '@/features/customer/data/query-keys';
import { MarketplaceHome } from '@/features/customer/home/MarketplaceHome';

/**
 * `/` is the public marketplace home for visitors. Signed-in people land on their mode's home
 * tab instead (the splash covers this screen while the session loads).
 */
export default function PublicHomeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { status } = useAuth();
  const { mode, ready } = useMode();
  const [refreshing, setRefreshing] = useState(false);
  if (status === 'loading' || !ready) return null;
  if (status === 'signedIn') return <Redirect href={mode === 'business' ? '/today' : '/home'} />;
  // A session that still owes its second factor finishes it before anything else.
  if (status === 'needsTwoFactor') return <Redirect href="/two-factor" />;
  return (
    <Screen
      title={t('public.home.title')}
      subtitle={t('public.home.subtitle')}
      edges={['top', 'bottom']}
      headerRight={
        <Button
          size="sm"
          label={t('common.signIn')}
          onPress={() => {
            router.push('/sign-in');
          }}
          testID="public-home-sign-in"
        />
      }
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void queryClient
          .invalidateQueries({ queryKey: customerKeys.marketplace.all })
          .finally(() => {
            setRefreshing(false);
          });
      }}
      testID="public-home-screen"
    >
      <MarketplaceHome />
    </Screen>
  );
}

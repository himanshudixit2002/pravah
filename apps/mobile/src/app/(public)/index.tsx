import { Button } from '@pravah/ui-native';
import { Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';
import { useAuth } from '@/providers/AuthProvider';
import { useMode } from '@/providers/ModeProvider';

/**
 * `/` is the public marketplace home for visitors. Signed-in people land on their mode's home
 * tab instead (the splash covers this screen while the session loads).
 */
export default function PublicHomeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { status } = useAuth();
  const { mode, ready } = useMode();
  if (status === 'loading' || !ready) return null;
  if (status === 'signedIn') return <Redirect href={mode === 'business' ? '/today' : '/home'} />;
  // A session that still owes its second factor finishes it before anything else.
  if (status === 'needsTwoFactor') return <Redirect href="/two-factor" />;
  return (
    <PlaceholderScreen
      title={t('placeholders.publicHome.title')}
      description={t('placeholders.publicHome.description')}
      testID="public-home-screen"
      edges={['top', 'bottom']}
    >
      <View className="gap-3">
        <Button
          label={t('common.signIn')}
          onPress={() => {
            router.push('/sign-in');
          }}
          fullWidth
          size="lg"
          testID="public-home-sign-in"
        />
        <Button
          variant="outline"
          label={t('placeholders.search.title')}
          onPress={() => {
            router.push('/search');
          }}
          fullWidth
        />
      </View>
    </PlaceholderScreen>
  );
}

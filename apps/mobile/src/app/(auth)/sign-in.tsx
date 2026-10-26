import { Button, SafeScreen, Text } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { SignInForm } from '@/components/auth/SignInForm';
import { useAuth } from '@/providers/AuthProvider';

export default function SignInScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { requestOtp } = useAuth();
  return (
    <SafeScreen scroll testID="sign-in-screen">
      <View className="gap-8 py-10">
        <View className="gap-2">
          <Text variant="display">{t('auth.signIn.title')}</Text>
          <Text tone="muted">{t('auth.signIn.subtitle')}</Text>
        </View>
        <SignInForm
          onSubmit={async (channel, destination) => {
            const sent = await requestOtp(channel, destination);
            if (sent.ok) router.push('/verify');
            return sent;
          }}
        />
        <Button
          variant="link"
          label={t('auth.signIn.browseAsGuest')}
          onPress={() => {
            router.replace('/');
          }}
        />
      </View>
    </SafeScreen>
  );
}

import { Button, SafeScreen, Text } from '@pravah/ui-native';
import { Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { CodeForm } from '@/components/auth/CodeForm';
import { Header } from '@/components/Header';
import { maskContact } from '@/lib/mask';
import { useAuth } from '@/providers/AuthProvider';

export default function VerifyScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { pendingOtp, verifyOtp, resendOtp, cancelOtp } = useAuth();
  // The destination lives in memory only; after a restart the flow starts over.
  if (pendingOtp === null) return <Redirect href="/sign-in" />;
  const destination = maskContact(
    pendingOtp.channel === 'phone'
      ? { phone: pendingOtp.destination, email: null }
      : { phone: null, email: pendingOtp.destination },
  );
  const startOver = () => {
    cancelOtp();
    router.replace('/sign-in');
  };
  return (
    <SafeScreen scroll testID="verify-screen">
      <Header title={t('auth.verify.title')} onBack={startOver} />
      <View className="gap-6 py-4">
        <Text tone="muted">{t('auth.verify.subtitle', { destination })}</Text>
        <CodeForm
          label={t('auth.verify.codeLabel')}
          submitLabel={t('auth.verify.submit')}
          submittingLabel={t('auth.verify.verifying')}
          onSubmit={verifyOtp}
          onResend={resendOtp}
          sentAt={pendingOtp.sentAt}
          testID="verify-form"
        />
        <Button variant="link" label={t('auth.verify.change')} onPress={startOver} />
      </View>
    </SafeScreen>
  );
}

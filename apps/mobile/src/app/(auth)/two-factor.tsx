import { Button, SafeScreen, Text } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { CodeForm } from '@/components/auth/CodeForm';
import { Header } from '@/components/Header';
import { useAuth } from '@/providers/AuthProvider';

/** The TOTP step for accounts with an authenticator (owners and admins are nudged to enrol). */
export default function TwoFactorScreen() {
  const { t } = useTranslation();
  const { verifyTotp, signOut } = useAuth();
  return (
    <SafeScreen scroll testID="two-factor-screen">
      <Header title={t('auth.twoFactor.title')} />
      <View className="gap-6 py-4">
        <Text tone="muted">{t('auth.twoFactor.subtitle')}</Text>
        <CodeForm
          label={t('auth.twoFactor.codeLabel')}
          submitLabel={t('auth.twoFactor.submit')}
          submittingLabel={t('auth.verify.verifying')}
          onSubmit={verifyTotp}
          testID="two-factor-form"
        />
        <Button
          variant="ghost"
          label={t('auth.twoFactor.signOut')}
          onPress={() => void signOut()}
        />
      </View>
    </SafeScreen>
  );
}

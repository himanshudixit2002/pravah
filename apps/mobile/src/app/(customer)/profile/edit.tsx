import { Button, Input } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useErrorMessage } from '@/hooks/useErrorMessage';
import { useProfile, useUpdateProfile } from '@/features/customer/account/use-account';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';

const NAME_MAX = 80;

/** The name businesses see on orders and reviews (masked publicly, "Priya M."). */
export default function EditProfileScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const describe = useErrorMessage();
  const profile = useProfile();
  const update = useUpdateProfile();
  const stateOf = useScreenStateOf();
  const [name, setName] = useState<string | null>(null);
  const value = name ?? profile.data?.displayName ?? '';
  const trimmed = value.trim();

  return (
    <Screen
      title={t('customer.profile.editTitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(profile, {})}
      testID="edit-profile-screen"
    >
      <Input
        label={t('customer.profile.displayName')}
        helperText={t('customer.profile.displayNameHelp')}
        value={value}
        onChangeText={setName}
        maxLength={NAME_MAX}
        autoComplete="name"
        textContentType="name"
        errorText={name !== null && trimmed === '' ? t('customer.profile.nameRequired') : undefined}
        testID="profile-name"
      />
      <InlineError error={update.error === null ? null : describe(update.error)} />
      <Button
        label={t('customer.profile.save')}
        loading={update.isPending}
        disabled={trimmed === '' || profile.data === undefined || trimmed === profile.data.displayName}
        onPress={() => {
          if (profile.data === undefined) return;
          update.mutate(
            { displayName: trimmed, expectedVersion: profile.data.version },
            { onSuccess: back },
          );
        }}
        fullWidth
        size="lg"
      />
    </Screen>
  );
}

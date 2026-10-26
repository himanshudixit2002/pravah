import { Button, Text, useToast } from '@pravah/ui-native';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useErrorMessage, type UserFacingError } from '@/hooks/useErrorMessage';
import { queryKeys } from '@/lib/query-keys';
import { useAuth } from '@/providers/AuthProvider';
import { useContainer } from '@/providers/ContainerProvider';
import { useMode } from '@/providers/ModeProvider';

/**
 * Opened from the invite link (`/invite/<token>`): accepting runs organizations' AcceptInvite,
 * which checks on the server that the invite is addressed to this person's phone or email.
 */
export default function InviteSheet() {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const container = useContainer();
  const queryClient = useQueryClient();
  const { status, personalContext } = useAuth();
  const { switchMode } = useMode();
  const describeError = useErrorMessage();
  const { token } = useLocalSearchParams<{ token: string }>();
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<UserFacingError | null>(null);

  const accept = async () => {
    setAccepting(true);
    setError(null);
    const accepted = await container.organizations.useCases.acceptInvite.execute(
      { token },
      personalContext(),
    );
    setAccepting(false);
    if (!accepted.ok) {
      setError(describeError(accepted.error));
      return;
    }
    container.analytics.track('invite_accepted', {});
    await queryClient.invalidateQueries({ queryKey: queryKeys.organizations.all });
    await switchMode('business', accepted.value.organizationId);
    toast.show({ title: t('invite.accepted'), tone: 'success' });
    router.back();
  };

  return (
    <View className="gap-4 p-4" testID="invite-sheet">
      <Text variant="h3">{t('invite.title')}</Text>
      {status === 'signedIn' ? (
        <>
          <Text tone="muted">{t('invite.description')}</Text>
          {error ? (
            <View accessible accessibilityRole="alert" className="gap-1">
              <Text tone="danger">{error.message}</Text>
              <Text variant="caption" tone="muted">
                {t('errors.code', { code: error.code })}
              </Text>
            </View>
          ) : null}
          <Button
            label={t('invite.accept')}
            loading={accepting}
            loadingLabel={t('invite.accepting')}
            onPress={() => void accept()}
            fullWidth
          />
        </>
      ) : (
        <>
          <Text tone="muted">{t('invite.signInFirst')}</Text>
          <Button
            label={t('common.signIn')}
            onPress={() => {
              router.replace('/sign-in');
            }}
            fullWidth
          />
        </>
      )}
    </View>
  );
}

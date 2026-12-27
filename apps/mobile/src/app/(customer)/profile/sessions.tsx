import { type SessionDto } from '@pravah/identity-access';
import { Badge, Button, ListItem, Text } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useErrorMessage } from '@/hooks/useErrorMessage';
import {
  useRevokeOtherSessions,
  useRevokeSession,
  useSessions,
} from '@/features/customer/account/use-account';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useRelativeTime } from '@/features/customer/shared/use-formatters';

/** Devices signed in to the account; any other one can be signed out from here. */
export default function SessionsScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const relative = useRelativeTime();
  const describe = useErrorMessage();
  const sessions = useSessions();
  const revoke = useRevokeSession();
  const revokeOthers = useRevokeOtherSessions();
  const stateOf = useScreenStateOf();
  const others = (sessions.data ?? []).filter((session) => !session.isCurrent);
  const failure = revoke.error ?? revokeOthers.error;

  const confirmRevoke = (session: SessionDto) => {
    Alert.alert(
      t('customer.sessions.revokeTitle'),
      t('customer.sessions.revokeBody', {
        device: session.deviceLabel ?? t('customer.sessions.unknownDevice'),
      }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('customer.sessions.revoke'),
          style: 'destructive',
          onPress: () => {
            revoke.mutate(session.id);
          },
        },
      ],
    );
  };

  return (
    <Screen
      title={t('customer.sessions.title')}
      subtitle={t('customer.sessions.subtitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(sessions, {})}
      refreshing={sessions.isRefetching}
      onRefresh={() => void sessions.refetch()}
      testID="sessions-screen"
    >
      <View>
        {(sessions.data ?? []).map((session) => (
          <ListItem
            key={session.id}
            title={session.deviceLabel ?? t('customer.sessions.unknownDevice')}
            subtitle={t('customer.sessions.lastActive', {
              platform: t(`customer.sessions.platforms.${session.platform}`),
              time: relative(session.lastSeenAt),
            })}
            trailing={
              session.isCurrent ? (
                <Badge label={t('customer.sessions.thisDevice')} tone="success" size="sm" />
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  label={t('customer.sessions.revoke')}
                  accessibilityHint={session.deviceLabel ?? undefined}
                  onPress={() => {
                    confirmRevoke(session);
                  }}
                />
              )
            }
            chevron={false}
            divider
          />
        ))}
      </View>
      <InlineError error={failure === null ? null : describe(failure)} />
      {others.length > 0 ? (
        <Button
          variant="destructive"
          label={t('customer.sessions.revokeOthers')}
          loading={revokeOthers.isPending}
          onPress={() => {
            revokeOthers.mutate();
          }}
          fullWidth
        />
      ) : (
        <Text variant="bodySm" tone="muted">
          {t('customer.sessions.onlyThis')}
        </Text>
      )}
    </Screen>
  );
}

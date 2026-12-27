import { type DataExportJobDto } from '@pravah/identity-access';
import { Badge, Button, Card, ListItem, SectionHeader, Switch, Text, type BadgeTone } from '@pravah/ui-native';
import * as WebBrowser from 'expo-web-browser';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useErrorMessage } from '@/hooks/useErrorMessage';
import { useContainer } from '@/providers/ContainerProvider';
import {
  useAccountDeletion,
  useDataExports,
  useProfile,
  useRequestDataExport,
  useUpdateProfile,
} from '@/features/customer/account/use-account';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useFormatters } from '@/features/customer/shared/use-formatters';

const EXPORT_TONES: Record<DataExportJobDto['status'], BadgeTone> = {
  queued: 'info',
  running: 'warning',
  done: 'success',
  failed: 'danger',
};

/** Web account page where finished exports are downloaded (signed file links live there). */
const PRIVACY_PATH = '/account/settings';

/** Marketing consent, "export my data" and "delete my account" (with the grace period). */
export default function PrivacyScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const fmt = useFormatters();
  const container = useContainer();
  const describe = useErrorMessage();
  const profile = useProfile();
  const updateProfile = useUpdateProfile();
  const exports = useDataExports();
  const requestExport = useRequestDataExport();
  const { request: requestDeletion, cancel: cancelDeletion } = useAccountDeletion();
  const stateOf = useScreenStateOf();
  const data = profile.data;
  const failure =
    updateProfile.error ?? requestExport.error ?? requestDeletion.error ?? cancelDeletion.error;
  const exportOpen = (exports.data ?? []).some(
    (job) => job.status === 'queued' || job.status === 'running',
  );

  const confirmDeletion = () => {
    Alert.alert(t('customer.privacy.deleteTitle'), t('customer.privacy.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('customer.privacy.deleteConfirm'),
        style: 'destructive',
        onPress: () => {
          requestDeletion.mutate();
        },
      },
    ]);
  };

  return (
    <Screen
      title={t('customer.privacy.title')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(profile, {})}
      testID="privacy-screen"
    >
      {data ? (
        <View className="gap-6">
          <View className="gap-2">
            <SectionHeader title={t('customer.privacy.consent')} />
            <Switch
              label={t('customer.privacy.marketing')}
              description={t('customer.privacy.marketingHelp')}
              value={data.marketingConsent}
              disabled={updateProfile.isPending}
              onValueChange={(marketingConsent) => {
                updateProfile.mutate({ marketingConsent, expectedVersion: data.version });
              }}
            />
          </View>

          <View className="gap-2">
            <SectionHeader title={t('customer.privacy.exportTitle')} />
            <Text variant="bodySm" tone="muted">
              {t('customer.privacy.exportHelp')}
            </Text>
            {(exports.data ?? []).map((job) => (
              <ListItem
                key={job.id}
                title={t('customer.privacy.requestedOn', { date: fmt.dateTime(job.requestedAt) })}
                subtitle={job.status === 'done' ? t('customer.privacy.exportReady') : undefined}
                trailing={
                  <Badge
                    label={t(`customer.privacy.exportStatus.${job.status}`)}
                    tone={EXPORT_TONES[job.status]}
                    size="sm"
                  />
                }
                onPress={
                  job.status === 'done'
                    ? () => void WebBrowser.openBrowserAsync(`${container.env.EXPO_PUBLIC_APP_URL}${PRIVACY_PATH}`)
                    : undefined
                }
                chevron={job.status === 'done'}
                divider
              />
            ))}
            <Button
              variant="outline"
              label={t('customer.privacy.exportRequest')}
              loading={requestExport.isPending}
              disabled={exportOpen}
              onPress={() => {
                requestExport.mutate();
              }}
              fullWidth
            />
          </View>

          <Card variant="outline" padding="md">
            <View className="gap-3">
              <Text variant="h4">{t('customer.privacy.deleteSection')}</Text>
              {data.status === 'deletion_scheduled' && data.deletionScheduledFor !== null ? (
                <>
                  <Text tone="warning">
                    {t('customer.privacy.deletionScheduled', {
                      date: fmt.date(data.deletionScheduledFor),
                    })}
                  </Text>
                  <Button
                    label={t('customer.privacy.cancelDeletion')}
                    loading={cancelDeletion.isPending}
                    onPress={() => {
                      cancelDeletion.mutate();
                    }}
                    fullWidth
                  />
                </>
              ) : (
                <>
                  <Text variant="bodySm" tone="muted">
                    {t('customer.privacy.deleteHelp')}
                  </Text>
                  <Button
                    variant="destructive"
                    label={t('customer.privacy.deleteAccount')}
                    loading={requestDeletion.isPending}
                    onPress={confirmDeletion}
                    fullWidth
                    testID="delete-account"
                  />
                </>
              )}
            </View>
          </Card>
          <InlineError error={failure === null ? null : describe(failure)} />
        </View>
      ) : null}
    </Screen>
  );
}

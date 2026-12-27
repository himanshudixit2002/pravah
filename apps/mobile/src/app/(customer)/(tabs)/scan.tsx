import { Button, Card, Spinner, Text, useToast } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { ClaimResultSheet } from '@/features/customer/claims/ClaimResultSheet';
import { useClaimFlow } from '@/features/customer/claims/use-claim-flow';
import { CustomerScanPanel } from '@/features/customer/scan/CustomerScanPanel';
import { InlineError } from '@/features/customer/shared/components/InlineError';

/**
 * Scan an invoice QR to claim at once (the result sheet shows what it earned, with scratch cards
 * and spins to play); Pravah links open directly; the manual path covers unreadable codes.
 */
export default function CustomerScanScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const flow = useClaimFlow();

  return (
    <Screen
      title={t('customer.scan.title')}
      subtitle={t('customer.scan.subtitle')}
      scroll={false}
      testID="customer-scan-screen"
    >
      <CustomerScanPanel
        paused={flow.submitting || flow.result !== null}
        onInvoice={(invoice) => {
          if (!flow.available) {
            toast.show({ id: 'scan-result', title: t('customer.unavailable.claims'), tone: 'info' });
            return;
          }
          flow.claim({ route: 'qr', token: invoice.token });
        }}
      />
      {flow.submitting ? (
        <Card variant="filled" padding="md">
          <View className="flex-row items-center gap-3" accessibilityLiveRegion="polite">
            <Spinner size="sm" accessibilityLabel={t('customer.scan.checking')} />
            <Text>{t('customer.scan.checking')}</Text>
          </View>
        </Card>
      ) : null}
      <InlineError error={flow.error} />
      <Button
        variant="outline"
        label={t('scanner.manualEntry')}
        onPress={() => {
          flow.clearError();
          router.push('/wallet/claims/new');
        }}
        fullWidth
        testID="scan-manual-entry"
      />
      <ClaimResultSheet claim={flow.result} onClose={flow.closeResult} />
    </Screen>
  );
}

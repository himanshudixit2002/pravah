import { Card, Divider, EmptyState, Text } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useContainer } from '@/providers/ContainerProvider';
import { BillClaimForm } from '@/features/customer/claims/BillClaimForm';
import { ClaimResultSheet } from '@/features/customer/claims/ClaimResultSheet';
import { CodeEntryForm } from '@/features/customer/claims/CodeEntryForm';
import { useClaimFlow } from '@/features/customer/claims/use-claim-flow';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { useNow } from '@/features/customer/shared/use-now';

/** Claiming without the camera: paste the receipt's code, or enter the bill's details. */
export default function NewClaimScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const container = useContainer();
  const nowMs = useNow();
  const flow = useClaimFlow();

  return (
    <Screen
      title={t('customer.claimForm.title')}
      subtitle={t('customer.claimForm.subtitle')}
      onBack={back}
      edges={['top', 'bottom']}
      testID="new-claim-screen"
    >
      {flow.available ? (
        <>
          <Card variant="outline" padding="md">
            <View className="gap-3">
              <Text variant="h4">{t('customer.claimForm.codeTitle')}</Text>
              <CodeEntryForm
                deepLinks={container.deepLinks}
                submitting={flow.submitting}
                onInvoice={(invoice) => {
                  flow.claim({ route: 'qr', token: invoice.token });
                }}
              />
            </View>
          </Card>
          <Divider label={t('customer.claimForm.or')} />
          <Card variant="outline" padding="md">
            <View className="gap-3">
              <Text variant="h4">{t('customer.claimForm.billTitle')}</Text>
              <Text variant="bodySm" tone="muted">
                {t('customer.claimForm.billHelp')}
              </Text>
              <BillClaimForm
                nowMs={nowMs}
                submitting={flow.submitting}
                onSubmit={(claim) => {
                  flow.claim({
                    route: 'invoiceNumber',
                    organizationId: claim.organizationId,
                    invoiceNumber: claim.invoiceNumber,
                    amount: claim.amount.toJSON(),
                    invoiceDate: claim.invoiceDate,
                  });
                }}
              />
            </View>
          </Card>
          <InlineError error={flow.error} />
        </>
      ) : (
        <EmptyState
          fill={false}
          title={t('common.comingInThisBuild')}
          description={t('customer.unavailable.claims')}
        />
      )}
      <ClaimResultSheet claim={flow.result} onClose={flow.closeResult} />
    </Screen>
  );
}

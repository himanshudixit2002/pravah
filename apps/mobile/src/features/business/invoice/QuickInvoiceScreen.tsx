import { Button, Text, TextArea, useToast } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useContainer } from '@/providers/ContainerProvider';
import { BillEditor } from '../cart/BillEditor';
import { useCartController } from '../cart/cart-state';
import { type CartCustomer } from '../cart/cart';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { useBusinessErrorMessage } from '../data/errors';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { useIssueInvoice } from '../pos/use-sales';

/**
 * A GST invoice in a few taps for a customer found by phone: products by search, scan or manual
 * entry, totals, issue (sales `IssueInvoice`), then share from the invoice screen. Payment follows
 * by the invoice's link or UPI, or at the counter later.
 */
export function QuickInvoiceScreen({
  initialCustomer,
}: {
  /** The customer the bill starts with (opened from a customer's screen). */
  readonly initialCustomer: CartCustomer | null;
}) {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const toast = useToast();
  const online = useOnlineStatus();
  const container = useContainer();
  const describeError = useBusinessErrorMessage();
  const { sales } = useBusinessServices();
  const { branch, can } = useBusinessSession();
  const controller = useCartController('INR', initialCustomer);
  const issue = useIssueInvoice();
  const [idempotencyKey] = useState(() => container.ids.next());
  const { cart, totals } = controller;

  const blocked =
    sales === null
      ? t('business.unavailable.sales')
      : branch === null
        ? t('business.pos.noBranch')
        : !can('invoice.issue')
          ? t('business.quickInvoice.notAllowed')
          : !online
            ? t('business.pos.offline')
            : null;

  return (
    <Screen
      title={t('business.quickInvoice.title')}
      subtitle={branch?.name ?? undefined}
      onBack={back}
      edges={['top', 'bottom']}
      testID="quick-invoice-screen"
    >
      {sales === null ? <UnavailableNotice description={t('business.unavailable.sales')} /> : null}
      <BillEditor controller={controller} allowCodes={false} testID="quick-invoice-bill" />
      <TextArea
        label={t('business.quickInvoice.note')}
        value={cart.note}
        onChangeText={(note) => {
          controller.dispatch({ type: 'note', note });
        }}
        maxLength={500}
        testID="quick-invoice-note"
      />
      <View className="gap-2">
        {blocked === null ? null : (
          <Text variant="caption" tone="muted">
            {blocked}
          </Text>
        )}
        <Button
          label={t('business.quickInvoice.issue')}
          size="lg"
          fullWidth
          loading={issue.isPending}
          disabled={blocked !== null || totals?.ok !== true}
          onPress={() => {
            if (branch === null) return;
            issue.mutate(
              { cart, branchId: branch.id, idempotencyKey },
              {
                onSuccess: (invoice) => {
                  container.haptics.play('actionConfirmed');
                  toast.show({
                    title: t('business.quickInvoice.issued', { number: invoice.number ?? '' }),
                    tone: 'success',
                  });
                  router.replace({
                    pathname: '/manage/invoices/[invoiceId]',
                    params: { invoiceId: invoice.id },
                  });
                },
                onError: () => {
                  container.haptics.play('actionFailed');
                },
              },
            );
          }}
          testID="quick-invoice-issue"
        />
        {issue.isError ? (
          <Text variant="bodySm" tone="danger" accessibilityRole="alert">
            {describeError(issue.error).message}
          </Text>
        ) : null}
      </View>
    </Screen>
  );
}

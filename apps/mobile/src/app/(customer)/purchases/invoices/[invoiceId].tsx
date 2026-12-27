import { DEFAULT_TIMEZONE } from '@pravah/kernel';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { ClaimResultSheet } from '@/features/customer/claims/ClaimResultSheet';
import { useClaimFlow } from '@/features/customer/claims/use-claim-flow';
import { InvoiceDetailView } from '@/features/customer/purchases/InvoiceDetailView';
import { useShareInvoicePdf } from '@/features/customer/purchases/use-invoice-pdf';
import { useInvoice } from '@/features/customer/purchases/use-purchases';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { calendarDateIn } from '@/features/customer/shared/format';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useCustomerErrorMessage } from '@/features/customer/shared/use-customer-error';

/** A bill from a linked business: details, PDF via the web route, and claiming its rewards. */
export default function InvoiceScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const describe = useCustomerErrorMessage();
  const { invoiceId } = useLocalSearchParams<{ invoiceId: string }>();
  const invoice = useInvoice(invoiceId);
  const share = useShareInvoicePdf();
  const flow = useClaimFlow();
  const stateOf = useScreenStateOf();
  const data = invoice.query.data;
  const shareError = share.error === null ? null : describe(share.error);

  return (
    <Screen
      title={t('customer.invoices.title')}
      subtitle={data?.businessName}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(invoice.query, {
        available: invoice.available,
        unavailableDescription: t('customer.unavailable.invoice'),
        skeleton: <DetailSkeleton />,
      })}
      refreshing={invoice.query.isRefetching}
      onRefresh={invoice.available ? () => void invoice.query.refetch() : undefined}
      testID="invoice-screen"
    >
      {data ? (
        <>
          <InvoiceDetailView
            invoice={data}
            sharing={share.isPending}
            claiming={flow.submitting}
            canClaim={flow.available}
            onShare={() => {
              share.mutate(data);
            }}
            onClaim={() => {
              const invoiceDate = calendarDateIn(data.issuedAt, DEFAULT_TIMEZONE);
              if (invoiceDate === null) return;
              flow.claim({
                route: 'invoiceNumber',
                organizationId: data.organizationId,
                invoiceNumber: data.number,
                amount: data.total,
                invoiceDate,
              });
            }}
            onOpenBusiness={() => {
              if (data.businessSlug !== null) {
                router.push({ pathname: '/business/[slug]', params: { slug: data.businessSlug } });
              }
            }}
            onOpenOrder={(orderId) => {
              router.push({ pathname: '/purchases/orders/[orderId]', params: { orderId } });
            }}
          />
          <InlineError error={shareError ?? flow.error} />
        </>
      ) : null}
      <ClaimResultSheet claim={flow.result} onClose={flow.closeResult} />
    </Screen>
  );
}

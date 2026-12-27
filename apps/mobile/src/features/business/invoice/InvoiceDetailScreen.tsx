import Ionicons from '@expo/vector-icons/Ionicons';
import { Badge, Button, Card, Divider, Money, Text, useTheme } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { Linking, Share, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { type InvoiceDto, type InvoiceStatus } from '../data/gateways/sales';
import { formatDateTime, quantityLabel, useLocale } from '../data/format';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { buildReceiptText, type ReceiptLabels } from '../pos/receipt';
import { useInvoice } from '../pos/use-sales';

const STATUS_TONES = {
  draft: 'neutral',
  issued: 'info',
  partially_paid: 'warning',
  paid: 'success',
  overdue: 'danger',
  void: 'neutral',
} as const satisfies Record<InvoiceStatus, string>;

/**
 * An issued invoice: lines, GST breakup, payments and balance, with the receipt shared through the
 * system share sheet (WhatsApp, SMS, a printer app) and the UPI request opened for what is due.
 */
export function InvoiceDetailScreen({ invoiceId }: { readonly invoiceId: string }) {
  const { t } = useTranslation();
  const back = useBack();
  const { sales } = useBusinessServices();
  const invoice = useInvoice(invoiceId);
  return (
    <Screen
      title={invoice.data?.number ?? t('business.invoice.title')}
      onBack={back}
      edges={['top', 'bottom']}
      state={
        sales === null
          ? { status: 'ready' }
          : invoice.isPending
            ? { status: 'loading' }
            : invoice.isError
              ? { status: 'error', error: invoice.error, onRetry: () => void invoice.refetch() }
              : { status: 'ready' }
      }
      testID="invoice-detail-screen"
    >
      {sales === null ? (
        <UnavailableNotice description={t('business.unavailable.sales')} />
      ) : invoice.data === undefined ? null : (
        <InvoiceBody invoice={invoice.data} />
      )}
    </Screen>
  );
}

function InvoiceBody({ invoice }: { readonly invoice: InvoiceDto }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const locale = useLocale();
  const { organization, branch, timezone } = useBusinessSession();
  const labels: ReceiptLabels = {
    invoice: t('business.receipt.invoice'),
    subtotal: t('business.cart.subtotal'),
    discounts: t('business.cart.discounts'),
    roundOff: t('business.cart.roundOff'),
    total: t('business.cart.total'),
    paid: t('business.receipt.paid'),
    change: t('business.receipt.change'),
    outstanding: t('business.receipt.outstanding'),
    view: t('business.receipt.view'),
    thanks: t('business.receipt.thanks'),
    methods: {
      cash: t('business.payment.methods.cash'),
      upi: t('business.payment.methods.upi'),
      card: t('business.payment.methods.card'),
    },
  };
  const share = () =>
    Share.share({
      title: t('business.receipt.shareTitle', { number: invoice.number ?? '' }),
      message: buildReceiptText(invoice, {
        businessName: organization.displayName,
        branchName: branch?.name ?? null,
        locale,
        timezone,
        labels,
      }),
    });
  const owes = invoice.outstanding.amount !== '0';

  return (
    <View className="gap-4">
      <View className="flex-row flex-wrap items-center gap-2">
        <Badge
          label={t(`business.invoice.status.${invoice.status}`)}
          tone={STATUS_TONES[invoice.status]}
        />
        {invoice.issuedAt === null ? null : (
          <Text variant="caption" tone="muted">
            {formatDateTime(invoice.issuedAt, locale, timezone)}
          </Text>
        )}
      </View>
      {invoice.customerName === null ? null : <Text variant="h4">{invoice.customerName}</Text>}
      <Card variant="outline" padding="md">
        <View className="gap-3">
          {invoice.lines.map((line) => (
            <View key={line.lineNo} className="flex-row items-start justify-between gap-3">
              <View className="flex-1">
                <Text variant="body">{line.description}</Text>
                <Text variant="caption" tone="muted">
                  {quantityLabel(line.quantity, line.unit)}
                </Text>
              </View>
              <Money value={line.total} locale={locale} variant="bodySm" />
            </View>
          ))}
          <Divider />
          {invoice.breakup.map((row) => (
            <View key={`${row.taxType}-${row.ratePercent}`} className="flex-row justify-between">
              <Text variant="bodySm" tone="muted">{`${row.taxType} ${row.ratePercent}%`}</Text>
              <Money value={row.tax} locale={locale} variant="bodySm" weight="regular" />
            </View>
          ))}
          <View className="flex-row items-center justify-between">
            <Text variant="h4">{t('business.cart.total')}</Text>
            <Money value={invoice.grandTotal} locale={locale} variant="h4" />
          </View>
          {owes ? (
            <View className="flex-row items-center justify-between">
              <Text variant="bodySm" tone="warning">
                {t('business.receipt.outstanding')}
              </Text>
              <Money value={invoice.outstanding} locale={locale} variant="body" tone="warning" />
            </View>
          ) : null}
          {invoice.amountInWords === null ? null : (
            <Text variant="caption" tone="muted">
              {invoice.amountInWords}
            </Text>
          )}
        </View>
      </Card>
      <Button
        label={t('business.receipt.share')}
        size="lg"
        fullWidth
        leftIcon={
          <Ionicons name="share-social-outline" size={20} color={theme.colors.primaryForeground} />
        }
        onPress={() => void share()}
        testID="invoice-share"
      />
      {owes && invoice.upiIntent !== null ? (
        <Button
          variant="outline"
          label={t('business.invoice.requestUpi')}
          fullWidth
          onPress={() => {
            if (invoice.upiIntent !== null) void Linking.openURL(invoice.upiIntent);
          }}
        />
      ) : null}
    </View>
  );
}

import Ionicons from '@expo/vector-icons/Ionicons';
import { Badge, Button, Card, ListItem, Money, SectionHeader, Text, useTheme } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type InvoiceDetail } from '../data/purchases';
import { useFormatters } from '../shared/use-formatters';
import { INVOICE_STATUS_KEYS, invoiceTone } from './PurchaseRow';

export interface InvoiceDetailViewProps {
  readonly invoice: InvoiceDetail;
  readonly sharing: boolean;
  readonly claiming: boolean;
  readonly canClaim: boolean;
  readonly onShare: () => void;
  readonly onClaim: () => void;
  readonly onOpenBusiness: () => void;
  readonly onOpenOrder: (orderId: string) => void;
}

/** A GST bill: lines, tax breakup, totals, amount in words, PDF share and claiming its rewards. */
export function InvoiceDetailView({
  invoice,
  sharing,
  claiming,
  canClaim,
  onShare,
  onClaim,
  onOpenBusiness,
  onOpenOrder,
}: InvoiceDetailViewProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const fmt = useFormatters();
  const outstanding =
    BigInt(invoice.total.amount) - BigInt(invoice.paid.amount) > 0n && invoice.status !== 'void';

  return (
    <View className="gap-5" testID="invoice-detail">
      <Card variant="outline" padding="md">
        <View className="gap-2">
          <View className="flex-row items-center justify-between gap-2">
            <Text variant="h4" className="flex-1" numberOfLines={1}>
              {t('customer.invoices.number', { number: invoice.number })}
            </Text>
            <Badge
              label={t(INVOICE_STATUS_KEYS[invoice.status])}
              tone={invoiceTone(invoice.status)}
              size="sm"
            />
          </View>
          <Text variant="bodySm" tone="muted">
            {t('customer.invoices.issuedOn', { date: fmt.date(invoice.issuedAt) })}
          </Text>
          {invoice.dueAt !== null && outstanding ? (
            <Text variant="bodySm" tone="warning">
              {t('customer.invoices.dueOn', { date: fmt.date(invoice.dueAt) })}
            </Text>
          ) : null}
          <Money value={invoice.total} locale={fmt.locale} variant="h2" />
          {invoice.status === 'partially_paid' ? (
            <Text variant="bodySm" tone="muted">
              {t('customer.invoices.paidSoFar', { amount: fmt.money(invoice.paid) })}
            </Text>
          ) : null}
        </View>
      </Card>

      <View className="flex-row gap-2">
        <Button
          variant="secondary"
          label={t('customer.invoices.share')}
          leftIcon={<Ionicons name="share-outline" size={18} color={theme.colors.secondaryForeground} />}
          loading={sharing}
          onPress={onShare}
          containerStyle={{ flex: 1 }}
          testID="invoice-share"
        />
        {canClaim && invoice.status !== 'void' ? (
          <Button
            variant="accent"
            label={t('customer.invoices.claim')}
            loading={claiming}
            onPress={onClaim}
            containerStyle={{ flex: 1 }}
          />
        ) : null}
      </View>

      <ListItem title={invoice.businessName} subtitle={t('customer.invoices.soldBy')} onPress={onOpenBusiness} divider />
      {invoice.sellerGstin !== null ? (
        <ListItem title={invoice.sellerGstin} subtitle={t('customer.invoices.gstin')} chevron={false} divider />
      ) : null}
      {invoice.orderId !== null ? (
        <ListItem
          title={t('customer.invoices.fromOrder')}
          onPress={() => {
            if (invoice.orderId !== null) onOpenOrder(invoice.orderId);
          }}
          divider
        />
      ) : null}

      <View className="gap-1">
        <SectionHeader title={t('customer.invoices.items')} />
        {invoice.lines.map((line) => (
          <ListItem
            key={line.id}
            title={line.description}
            subtitle={[
              t('customer.orders.lineQuantity', {
                quantity: line.quantity,
                unit: line.unit,
                price: fmt.money(line.unitPrice),
              }),
              line.hsnSac === null ? null : t('customer.invoices.hsn', { code: line.hsnSac }),
            ]
              .filter((part): part is string => part !== null)
              .join(' · ')}
            trailing={<Money value={line.total} locale={fmt.locale} variant="label" />}
            chevron={false}
            divider
          />
        ))}
      </View>

      <View className="gap-1.5">
        <Row label={t('customer.orders.subtotal')} value={fmt.money(invoice.subtotal)} />
        {invoice.discount.amount !== '0' ? (
          <Row label={t('customer.orders.discount')} value={`-${fmt.money(invoice.discount)}`} />
        ) : null}
        {invoice.taxBreakup.map((row) => (
          <Row key={row.label} label={row.label} value={fmt.money(row.amount)} />
        ))}
        {invoice.roundOff.amount !== '0' ? (
          <Row label={t('customer.invoices.roundOff')} value={fmt.money(invoice.roundOff)} />
        ) : null}
        <Row label={t('customer.orders.total')} value={fmt.money(invoice.total)} strong />
        {invoice.amountInWords !== null ? (
          <Text variant="caption" tone="muted">
            {invoice.amountInWords}
          </Text>
        ) : null}
        {invoice.placeOfSupply !== null ? (
          <Text variant="caption" tone="muted">
            {t('customer.invoices.placeOfSupply', { place: invoice.placeOfSupply })}
          </Text>
        ) : null}
      </View>

      {invoice.notes !== null ? (
        <View className="gap-1">
          <SectionHeader title={t('customer.invoices.notes')} />
          <Text variant="bodySm" tone="muted">
            {invoice.notes}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function Row({
  label,
  value,
  strong = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly strong?: boolean;
}) {
  return (
    <View className="flex-row justify-between gap-3">
      <Text variant={strong ? 'body' : 'bodySm'} weight={strong ? 'bold' : 'regular'} tone={strong ? 'default' : 'muted'}>
        {label}
      </Text>
      <Text variant={strong ? 'body' : 'bodySm'} weight={strong ? 'bold' : 'regular'}>
        {value}
      </Text>
    </View>
  );
}

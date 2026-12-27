import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Button,
  Card,
  cn,
  CountdownTimer,
  ListItem,
  Money,
  SectionHeader,
  Spinner,
  Text,
  tw,
  useTheme,
  VoucherCard,
} from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type VoucherDetail, type VoucherQr } from '../data/rewards';
import { PayloadQrCode } from '../qr/PayloadQrCode';
import { useFormatters } from '../shared/use-formatters';
import { cardStatusOf, useVoucherCardCopy } from './voucher-labels';

export interface VoucherDetailViewProps {
  readonly voucher: VoucherDetail;
  readonly nowMs: number;
  /** Null while loading or when the voucher can no longer be redeemed. */
  readonly qr: VoucherQr | null;
  readonly qrLoading: boolean;
  readonly onShowFullScreen: () => void;
  readonly onOpenBusiness: () => void;
}

const QR_SIZE = 232;

/** One voucher: the ticket, its redemption QR, the details and "why did I get this?". */
export function VoucherDetailView({
  voucher,
  nowMs,
  qr,
  qrLoading,
  onShowFullScreen,
  onOpenBusiness,
}: VoucherDetailViewProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const fmt = useFormatters();
  const copy = useVoucherCardCopy();
  const status = cardStatusOf(voucher, nowMs);
  const active = status === 'active';

  return (
    <View className="gap-5" testID="voucher-detail">
      <VoucherCard
        brandName={voucher.businessName}
        title={voucher.title}
        subtitle={voucher.subtitle ?? undefined}
        code={voucher.code}
        expiresAt={voucher.expiresAt ?? undefined}
        status={status}
        statusLabels={copy.statusLabels}
        expiresLabel={copy.expiresLabel}
        flipHint={copy.flipHint}
        termsTitle={copy.termsTitle}
        terms={voucher.terms ?? undefined}
      />

      {active ? (
        <Card variant="outline" padding="lg">
          <View className="items-center gap-3">
            <Text variant="h4" align="center">
              {t('customer.voucher.showAtCounter')}
            </Text>
            <View
              className={cn('items-center justify-center rounded-2xl', tw.border)}
              style={{ width: QR_SIZE, height: QR_SIZE }}
            >
              {qr !== null ? (
                <PayloadQrCode
                  payload={qr.payload}
                  size={QR_SIZE}
                  accessibilityLabel={t('customer.wallet.qrLabel', {
                    business: voucher.businessName,
                  })}
                  testID="voucher-qr"
                />
              ) : qrLoading ? (
                <Spinner accessibilityLabel={t('common.loading')} />
              ) : (
                <Text variant="bodySm" tone="muted" align="center">
                  {t('customer.voucher.qrUnavailable')}
                </Text>
              )}
            </View>
            <Text variant="mono" weight="bold" selectable style={{ letterSpacing: 2 }}>
              {voucher.code}
            </Text>
            {voucher.expiresAt !== null ? (
              <View className="flex-row items-center gap-2">
                <Text variant="caption" tone="muted">
                  {copy.expiresLabel}
                </Text>
                <CountdownTimer
                  target={voucher.expiresAt}
                  textVariant="label"
                  expiredLabel={t('customer.wallet.ribbon.expired')}
                />
              </View>
            ) : null}
            <Button
              label={t('customer.voucher.fullScreen')}
              variant="secondary"
              leftIcon={<Ionicons name="expand-outline" size={18} color={theme.colors.secondaryForeground} />}
              onPress={onShowFullScreen}
              disabled={qr === null}
              testID="voucher-full-screen"
            />
          </View>
        </Card>
      ) : null}

      <View className="gap-1">
        <SectionHeader title={t('customer.voucher.details')} />
        <ListItem
          title={voucher.businessName}
          subtitle={t('customer.voucher.issuedBy')}
          onPress={onOpenBusiness}
          divider
        />
        <ListItem
          title={fmt.date(voucher.issuedAt)}
          subtitle={t('customer.voucher.issuedOn')}
          chevron={false}
        />
        {voucher.expiresAt !== null ? (
          <ListItem
            title={fmt.date(voucher.expiresAt)}
            subtitle={t('customer.voucher.expiresOn')}
            chevron={false}
          />
        ) : null}
        {voucher.redeemedAt !== null ? (
          <ListItem
            title={fmt.dateTime(voucher.redeemedAt)}
            subtitle={t('customer.voucher.redeemedOn')}
            chevron={false}
          />
        ) : null}
        {voucher.value !== null ? (
          <ListItem
            title={t('customer.voucher.value')}
            trailing={<Money value={voucher.value} locale={fmt.locale} />}
            chevron={false}
          />
        ) : null}
        {voucher.giftName !== null ? (
          <ListItem
            title={voucher.giftName}
            subtitle={t('customer.voucher.gift')}
            chevron={false}
          />
        ) : null}
        {voucher.campaignName !== null ? (
          <ListItem
            title={voucher.campaignName}
            subtitle={t('customer.voucher.campaign')}
            chevron={false}
          />
        ) : null}
      </View>

      {voucher.explanation.length > 0 ? (
        <View className="gap-2" testID="voucher-explanation">
          <SectionHeader title={t('customer.voucher.why')} />
          {voucher.explanation.map((line, index) => (
            <View key={`${index}-${line.text}`} className="flex-row items-start gap-2">
              <Ionicons
                name={line.passed ? 'checkmark-circle' : 'close-circle'}
                size={18}
                color={line.passed ? theme.colors.success : theme.colors.mutedForeground}
                accessibilityLabel={
                  line.passed ? t('customer.voucher.conditionMet') : t('customer.voucher.conditionNotMet')
                }
              />
              <Text variant="bodySm" className="flex-1">
                {line.text}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {voucher.terms !== null ? (
        <View className="gap-2">
          <SectionHeader title={copy.termsTitle} />
          <Text variant="bodySm" tone="muted">
            {voucher.terms}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

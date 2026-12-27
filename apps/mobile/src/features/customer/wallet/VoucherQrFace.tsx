import { Button, cn, Spinner, Text, tw } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useErrorMessage } from '@/hooks/useErrorMessage';
import { type WalletItem } from '../data/rewards';
import { PayloadQrCode } from '../qr/PayloadQrCode';
import { useVoucherQr } from './use-wallet';

const QR_SIZE = 140;

export interface VoucherQrFaceProps {
  readonly item: WalletItem;
  readonly onFlipBack: () => void;
  readonly onOpenFullScreen: () => void;
}

/** Back of an active voucher card: the signed QR the cashier scans, the code, full-screen view. */
export function VoucherQrFace({ item, onFlipBack, onOpenFullScreen }: VoucherQrFaceProps) {
  const { t } = useTranslation();
  const describeError = useErrorMessage();
  const { query } = useVoucherQr(item.id);
  return (
    <View className={cn('flex-1 flex-row items-center gap-4 rounded-2xl border p-3', tw.card, tw.border)}>
      <View className="items-center justify-center" style={{ width: QR_SIZE, height: QR_SIZE }}>
        {query.data ? (
          <PayloadQrCode
            payload={query.data.payload}
            size={QR_SIZE}
            accessibilityLabel={t('customer.wallet.qrLabel', { business: item.businessName })}
          />
        ) : query.isError ? (
          <Text variant="caption" tone="danger" align="center">
            {describeError(query.error).message}
          </Text>
        ) : (
          <Spinner accessibilityLabel={t('common.loading')} />
        )}
      </View>
      <View className="flex-1 gap-1.5">
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {item.businessName}
        </Text>
        <Text variant="mono" weight="bold" selectable>
          {item.code}
        </Text>
        <Text variant="caption" tone="muted">
          {t('customer.wallet.showAtCounter')}
        </Text>
        <View className="flex-row flex-wrap gap-2 pt-1">
          <Button size="sm" variant="secondary" label={t('customer.wallet.fullScreen')} onPress={onOpenFullScreen} />
          <Button size="sm" variant="ghost" label={t('customer.wallet.showFront')} onPress={onFlipBack} />
        </View>
      </View>
    </View>
  );
}

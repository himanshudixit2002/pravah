import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useNow } from '@/features/customer/shared/use-now';
import { useVoucher, useVoucherQr } from '@/features/customer/wallet/use-wallet';
import { cardStatusOf } from '@/features/customer/wallet/voucher-labels';
import { VoucherDetailView } from '@/features/customer/wallet/VoucherDetailView';

export default function VoucherDetailScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const { voucherId } = useLocalSearchParams<{ voucherId: string }>();
  const voucher = useVoucher(voucherId);
  const nowMs = useNow();
  const redeemable =
    voucher.query.data !== undefined && cardStatusOf(voucher.query.data, nowMs) === 'active';
  const qr = useVoucherQr(voucherId, redeemable);
  const stateOf = useScreenStateOf();

  return (
    <Screen
      title={t('customer.voucher.title')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(voucher.query, {
        available: voucher.available,
        unavailableDescription: t('customer.unavailable.wallet'),
        skeleton: <DetailSkeleton />,
      })}
      refreshing={voucher.query.isRefetching}
      onRefresh={voucher.available ? () => void voucher.query.refetch() : undefined}
      testID="voucher-screen"
    >
      {voucher.query.data ? (
        <VoucherDetailView
          voucher={voucher.query.data}
          nowMs={nowMs}
          qr={redeemable ? (qr.query.data ?? null) : null}
          qrLoading={redeemable && qr.query.isPending}
          onShowFullScreen={() => {
            router.push({ pathname: '/wallet/vouchers/[voucherId]/qr', params: { voucherId } });
          }}
          onOpenBusiness={() => {
            const slug = voucher.query.data?.businessSlug;
            if (slug) router.push({ pathname: '/business/[slug]', params: { slug } });
          }}
        />
      ) : null}
    </Screen>
  );
}

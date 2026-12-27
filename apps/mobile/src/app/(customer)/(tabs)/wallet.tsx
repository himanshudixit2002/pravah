import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Screen } from '@/components/Screen';
import { CardGridSkeleton } from '@/components/Skeletons';
import { InlineState } from '@/features/customer/shared/components/InlineState';
import { ShortcutGrid } from '@/features/customer/shared/components/ShortcutGrid';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useForwardParam } from '@/features/customer/shared/use-forward-param';
import { useNow } from '@/features/customer/shared/use-now';
import { FlippableVoucher } from '@/features/customer/wallet/FlippableVoucher';
import { useWallet } from '@/features/customer/wallet/use-wallet';
import { VoucherQrFace } from '@/features/customer/wallet/VoucherQrFace';
import { DEFAULT_WALLET_FILTER } from '@/features/customer/wallet/wallet-filter';
import { WalletList } from '@/features/customer/wallet/WalletList';

/** Every voucher and coupon across businesses, with the routes into claims, draws and loyalty. */
export default function WalletScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ voucherId?: string; claimId?: string }>();
  useForwardParam('voucherId', params.voucherId, (voucherId) => ({
    pathname: '/wallet/vouchers/[voucherId]',
    params: { voucherId },
  }));
  useForwardParam('claimId', params.claimId, (claimId) => ({
    pathname: '/wallet/claims/[claimId]',
    params: { claimId },
  }));
  const wallet = useWallet();
  const stateOf = useScreenStateOf();
  const nowMs = useNow();
  const [filter, setFilter] = useState(DEFAULT_WALLET_FILTER);
  const openVoucher = (voucherId: string) => {
    router.push({ pathname: '/wallet/vouchers/[voucherId]', params: { voucherId } });
  };

  return (
    <Screen
      title={t('customer.wallet.title')}
      subtitle={t('customer.wallet.subtitle')}
      refreshing={wallet.query.isRefetching}
      onRefresh={wallet.available ? () => void wallet.query.refetch() : undefined}
      testID="wallet-screen"
    >
      <ShortcutGrid
        items={[
          {
            key: 'claims',
            label: t('customer.wallet.shortcuts.claims'),
            icon: 'document-text-outline',
            onPress: () => {
              router.push('/wallet/claims');
            },
            testID: 'wallet-claims',
          },
          {
            key: 'draws',
            label: t('customer.wallet.shortcuts.draws'),
            icon: 'ticket-outline',
            onPress: () => {
              router.push('/wallet/draws');
            },
          },
          {
            key: 'winnings',
            label: t('customer.wallet.shortcuts.winnings'),
            icon: 'trophy-outline',
            onPress: () => {
              router.push('/wallet/winnings');
            },
          },
          {
            key: 'loyalty',
            label: t('customer.wallet.shortcuts.loyalty'),
            icon: 'star-outline',
            onPress: () => {
              router.push('/wallet/loyalty');
            },
          },
        ]}
      />
      <InlineState
        state={stateOf(wallet.query, {
          available: wallet.available,
          unavailableDescription: t('customer.unavailable.wallet'),
          skeleton: <CardGridSkeleton cards={2} />,
          isEmpty: (items) => items.length === 0,
          empty: {
            title: t('customer.wallet.emptyTitle'),
            description: t('customer.wallet.emptyDescription'),
            action: {
              label: t('customer.wallet.scanToClaim'),
              onPress: () => {
                router.navigate('/scan');
              },
            },
          },
        })}
      >
        <WalletList
          items={wallet.query.data ?? []}
          nowMs={nowMs}
          filter={filter}
          onFilterChange={setFilter}
          onOpenItem={(item) => {
            openVoucher(item.id);
          }}
          renderActive={(item) => (
            <FlippableVoucher
              item={item}
              testID={`wallet-voucher-${item.id}`}
              renderBack={(flipBack) => (
                <VoucherQrFace
                  item={item}
                  onFlipBack={flipBack}
                  onOpenFullScreen={() => {
                    openVoucher(item.id);
                  }}
                />
              )}
            />
          )}
        />
      </InlineState>
    </Screen>
  );
}

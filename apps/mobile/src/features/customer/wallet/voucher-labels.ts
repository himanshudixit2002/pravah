import { type VoucherStatus } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { type WalletItem } from '../data/rewards';
import { walletTabOf } from './wallet-filter';

/** The design system card's status for an item: revoked items show the "cancelled" ribbon. */
export function cardStatusOf(item: WalletItem, nowMs: number): VoucherStatus {
  if (item.state === 'revoked') return 'locked';
  switch (walletTabOf(item, nowMs)) {
    case 'active':
      return 'active';
    case 'used':
      return 'redeemed';
    case 'expired':
      return 'expired';
  }
}

export interface VoucherCardCopy {
  readonly statusLabels: Partial<Record<VoucherStatus, string>>;
  readonly expiresLabel: string;
  readonly flipHint: string;
  readonly termsTitle: string;
}

/** Translated strings the voucher card needs (it ships English defaults only). */
export function useVoucherCardCopy(): VoucherCardCopy {
  const { t } = useTranslation();
  return {
    statusLabels: {
      redeemed: t('customer.wallet.ribbon.redeemed'),
      expired: t('customer.wallet.ribbon.expired'),
      locked: t('customer.wallet.ribbon.revoked'),
    },
    expiresLabel: t('customer.wallet.expiresIn'),
    flipHint: t('customer.wallet.flipHint'),
    termsTitle: t('customer.wallet.terms'),
  };
}

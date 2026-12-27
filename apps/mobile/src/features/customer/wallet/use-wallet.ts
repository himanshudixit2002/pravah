import { unwrapAsync } from '@/lib/errors';
import { useCustomerSources } from '../data/CustomerSourcesProvider';
import { customerKeys } from '../data/query-keys';
import { type VoucherDetail, type VoucherQr, type WalletItem } from '../data/rewards';
import { useSourceQuery, type SourcedQuery } from '../data/use-source-query';
import { useViewer } from '../shared/use-viewer';

/**
 * Wallet reads. They stay in the offline snapshot on purpose: a voucher must open at the counter
 * without signal. The snapshot is app-private and the shell wipes it on sign-out.
 */
export function useWallet(): SourcedQuery<readonly WalletItem[]> {
  const { rewards } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: rewards,
    queryKey: customerKeys.rewards.wallet(viewer.key),
    run: (source) => unwrapAsync(source.getWallet({}, viewer.actor())),
    enabled: viewer.signedIn,
  });
}

export function useVoucher(voucherId: string): SourcedQuery<VoucherDetail> {
  const { rewards } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: rewards,
    queryKey: customerKeys.rewards.voucher(viewer.key, voucherId),
    run: (source) => unwrapAsync(source.getVoucher({ voucherId }, viewer.actor())),
    enabled: viewer.signedIn && voucherId !== '',
  });
}

/** The signed payload behind a voucher's QR code, fetched when the QR is first shown. */
export function useVoucherQr(voucherId: string, enabled = true): SourcedQuery<VoucherQr> {
  const { rewards } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: rewards,
    queryKey: customerKeys.rewards.voucherQr(viewer.key, voucherId),
    run: (source) => unwrapAsync(source.getVoucherQr({ voucherId }, viewer.actor())),
    enabled: enabled && viewer.signedIn && voucherId !== '',
  });
}

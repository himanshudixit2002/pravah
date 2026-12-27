import { BottomSheet } from '@pravah/ui-native';
import { useRouter, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { type ClaimDetail } from '../data/rewards';
import { ClaimResultContent } from './ClaimResultContent';

/** The claim result as a gesture-driven sheet over the scanner or the manual claim form. */
export function ClaimResultSheet({
  claim,
  onClose,
}: {
  readonly claim: ClaimDetail | null;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const go = (href: Href) => {
    onClose();
    router.push(href);
  };
  return (
    <BottomSheet
      open={claim !== null}
      onClose={onClose}
      snapPoints={[0.7, 0.95]}
      scrollable
      title={t('customer.claimResult.sheetTitle')}
      closeLabel={t('common.close')}
      testID="claim-result-sheet"
    >
      {claim === null ? null : (
        <ClaimResultContent
          claim={claim}
          onDone={onClose}
          onViewClaim={() => {
            go({ pathname: '/wallet/claims/[claimId]', params: { claimId: claim.id } });
          }}
          onRewardAction={(reward, action) => {
            if (action === 'play' && reward.playId !== null) {
              go({ pathname: '/wallet/plays/[playId]', params: { playId: reward.playId } });
            } else if (action === 'voucher' && reward.voucherId !== null) {
              go({ pathname: '/wallet/vouchers/[voucherId]', params: { voucherId: reward.voucherId } });
            } else if (action === 'draw' && reward.drawId !== null) {
              go({ pathname: '/draw/[id]', params: { id: reward.drawId } });
            }
          }}
        />
      )}
    </BottomSheet>
  );
}

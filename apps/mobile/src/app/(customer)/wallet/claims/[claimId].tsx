import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { ClaimDetailView } from '@/features/customer/claims/ClaimDetailView';
import { useClaim } from '@/features/customer/claims/use-claims';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';

/** One claim with live status (Realtime), the review timeline and the rewards it earned. */
export default function ClaimDetailScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const { claimId } = useLocalSearchParams<{ claimId: string }>();
  const claim = useClaim(claimId);
  const stateOf = useScreenStateOf();

  return (
    <Screen
      title={t('customer.claims.detailTitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(claim.query, {
        available: claim.available,
        unavailableDescription: t('customer.unavailable.claims'),
        skeleton: <DetailSkeleton />,
      })}
      refreshing={claim.query.isRefetching}
      onRefresh={claim.available ? () => void claim.query.refetch() : undefined}
      testID="claim-screen"
    >
      {claim.query.data ? (
        <ClaimDetailView
          claim={claim.query.data}
          onRewardAction={(reward, action) => {
            if (action === 'play' && reward.playId !== null) {
              router.push({ pathname: '/wallet/plays/[playId]', params: { playId: reward.playId } });
            } else if (action === 'voucher' && reward.voucherId !== null) {
              router.push({
                pathname: '/wallet/vouchers/[voucherId]',
                params: { voucherId: reward.voucherId },
              });
            } else if (action === 'draw' && reward.drawId !== null) {
              router.push({ pathname: '/draw/[id]', params: { id: reward.drawId } });
            }
          }}
        />
      ) : null}
    </Screen>
  );
}

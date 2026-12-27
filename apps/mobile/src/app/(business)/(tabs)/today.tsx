import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { TodayScreen } from '@/features/business/today/TodayScreen';

/** Today tab. A claim notification lands here with the claim id and opens the claim. */
export default function TodayRoute() {
  const router = useRouter();
  const { claimId } = useLocalSearchParams<{ claimId?: string }>();
  useEffect(() => {
    if (claimId !== undefined && claimId !== '') {
      router.push({ pathname: '/manage/claims/[claimId]', params: { claimId } });
    }
  }, [claimId, router]);
  return <TodayScreen />;
}

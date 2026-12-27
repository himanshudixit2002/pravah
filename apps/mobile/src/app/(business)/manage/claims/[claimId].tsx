import { useLocalSearchParams } from 'expo-router';
import { ClaimDetailScreen } from '@/features/business/claims/ClaimDetailScreen';

export default function ClaimRoute() {
  const { claimId } = useLocalSearchParams<{ claimId: string }>();
  return <ClaimDetailScreen claimId={claimId} />;
}

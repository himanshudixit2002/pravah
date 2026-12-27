import { useLocalSearchParams } from 'expo-router';
import { ProofScreen } from '@/features/business/orders/ProofScreen';

export default function ProofRoute() {
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  return <ProofScreen orderId={orderId} />;
}

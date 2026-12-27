import { useLocalSearchParams } from 'expo-router';
import { CustomerScreen } from '@/features/business/customers/CustomerScreen';

export default function CustomerRoute() {
  const { customerId } = useLocalSearchParams<{ customerId: string }>();
  return <CustomerScreen customerId={customerId} />;
}

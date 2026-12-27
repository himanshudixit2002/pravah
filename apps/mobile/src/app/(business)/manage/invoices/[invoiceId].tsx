import { useLocalSearchParams } from 'expo-router';
import { InvoiceDetailScreen } from '@/features/business/invoice/InvoiceDetailScreen';

export default function InvoiceRoute() {
  const { invoiceId } = useLocalSearchParams<{ invoiceId: string }>();
  return <InvoiceDetailScreen invoiceId={invoiceId} />;
}

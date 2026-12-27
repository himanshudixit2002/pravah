import { useLocalSearchParams } from 'expo-router';
import { QuickInvoiceScreen } from '@/features/business/invoice/QuickInvoiceScreen';

/** Opened from a customer's screen it starts with that customer on the bill. */
export default function QuickInvoiceRoute() {
  const { customerId, customerName, customerPhone } = useLocalSearchParams<{
    customerId?: string;
    customerName?: string;
    customerPhone?: string;
  }>();
  return (
    <QuickInvoiceScreen
      initialCustomer={
        customerId === undefined || customerName === undefined
          ? null
          : { id: customerId, name: customerName, phone: customerPhone ?? null }
      }
    />
  );
}

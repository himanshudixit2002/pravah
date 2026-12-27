import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { PosScreen } from '@/features/business/pos/PosScreen';

/** Billing tab (POS). A notification about an invoice lands here with its id and opens it. */
export default function BillingScreen() {
  const router = useRouter();
  const { invoiceId } = useLocalSearchParams<{ invoiceId?: string }>();
  useEffect(() => {
    if (invoiceId !== undefined && invoiceId !== '') {
      router.push({ pathname: '/manage/invoices/[invoiceId]', params: { invoiceId } });
    }
  }, [invoiceId, router]);
  return <PosScreen />;
}

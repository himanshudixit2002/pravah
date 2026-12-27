import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { MoreScreen } from '@/features/business/more/MoreScreen';

/** More tab. A low-stock notification lands here with the product id and opens its stock. */
export default function MoreRoute() {
  const router = useRouter();
  const { productId } = useLocalSearchParams<{ productId?: string }>();
  useEffect(() => {
    if (productId !== undefined && productId !== '') {
      router.push({ pathname: '/manage/stock/[productId]', params: { productId } });
    }
  }, [productId, router]);
  return <MoreScreen />;
}

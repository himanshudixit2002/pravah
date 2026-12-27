import { useLocalSearchParams } from 'expo-router';
import { StockItemScreen } from '@/features/business/stock/StockItemScreen';

export default function StockItemRoute() {
  const { productId, variantId } = useLocalSearchParams<{
    productId: string;
    variantId?: string;
  }>();
  return <StockItemScreen productId={productId} variantId={variantId ?? null} />;
}

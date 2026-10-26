import { useTranslation } from 'react-i18next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';

export default function OrdersScreen() {
  const { t } = useTranslation();
  return (
    <PlaceholderScreen
      title={t('placeholders.orders.title')}
      description={t('placeholders.orders.description')}
      testID="orders-screen"
    />
  );
}

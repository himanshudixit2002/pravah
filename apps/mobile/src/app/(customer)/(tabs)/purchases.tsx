import { useTranslation } from 'react-i18next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';

export default function PurchasesScreen() {
  const { t } = useTranslation();
  return (
    <PlaceholderScreen
      title={t('placeholders.purchases.title')}
      description={t('placeholders.purchases.description')}
      testID="purchases-screen"
    />
  );
}

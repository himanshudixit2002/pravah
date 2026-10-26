import { useTranslation } from 'react-i18next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';
import { useBack } from '@/hooks/useBack';

export default function ProductScreen() {
  const { t } = useTranslation();
  const back = useBack();
  return (
    <PlaceholderScreen
      title={t('placeholders.product.title')}
      description={t('placeholders.product.description')}
      testID="product-screen"
      edges={['top', 'bottom']}
      onBack={back}
    />
  );
}

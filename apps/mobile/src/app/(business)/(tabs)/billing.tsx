import { useTranslation } from 'react-i18next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';

export default function BillingScreen() {
  const { t } = useTranslation();
  return (
    <PlaceholderScreen
      title={t('placeholders.billing.title')}
      description={t('placeholders.billing.description')}
      testID="billing-screen"
    />
  );
}

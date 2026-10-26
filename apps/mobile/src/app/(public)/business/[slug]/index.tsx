import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';
import { useBack } from '@/hooks/useBack';

export default function StorefrontScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return (
    <PlaceholderScreen
      title={t('placeholders.storefront.title')}
      description={t('placeholders.storefront.description', { slug })}
      testID="storefront-screen"
      edges={['top', 'bottom']}
      onBack={back}
    />
  );
}

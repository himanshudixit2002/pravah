import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';
import { useBack } from '@/hooks/useBack';

export default function SearchScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const { q } = useLocalSearchParams<{ q?: string }>();
  return (
    <PlaceholderScreen
      title={typeof q === 'string' && q.length > 0 ? q : t('placeholders.search.title')}
      description={t('placeholders.search.description')}
      testID="search-screen"
      edges={['top', 'bottom']}
      onBack={back}
    />
  );
}

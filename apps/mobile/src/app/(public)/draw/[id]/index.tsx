import { useTranslation } from 'react-i18next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';
import { useBack } from '@/hooks/useBack';

export default function DrawScreen() {
  const { t } = useTranslation();
  const back = useBack();
  return (
    <PlaceholderScreen
      title={t('placeholders.draw.title')}
      description={t('placeholders.draw.description')}
      testID="draw-screen"
      edges={['top', 'bottom']}
      onBack={back}
    />
  );
}

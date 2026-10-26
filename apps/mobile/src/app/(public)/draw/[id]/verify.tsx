import { useTranslation } from 'react-i18next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';
import { useBack } from '@/hooks/useBack';

export default function DrawVerifyScreen() {
  const { t } = useTranslation();
  const back = useBack();
  return (
    <PlaceholderScreen
      title={t('placeholders.drawVerify.title')}
      description={t('placeholders.drawVerify.description')}
      testID="draw-verify-screen"
      edges={['top', 'bottom']}
      onBack={back}
    />
  );
}

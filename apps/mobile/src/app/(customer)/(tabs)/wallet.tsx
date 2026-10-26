import { useTranslation } from 'react-i18next';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';

export default function WalletScreen() {
  const { t } = useTranslation();
  return (
    <PlaceholderScreen
      title={t('placeholders.wallet.title')}
      description={t('placeholders.wallet.description')}
      testID="wallet-screen"
    />
  );
}

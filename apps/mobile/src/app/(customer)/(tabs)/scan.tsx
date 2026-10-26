import { useTranslation } from 'react-i18next';
import { CodeScanPanel } from '@/components/CodeScanPanel';
import { Screen } from '@/components/Screen';

/** Scan tab of customer mode: Pravah links open at once; invoice claims arrive with the customer item. */
export default function CustomerScanScreen() {
  const { t } = useTranslation();
  return (
    <Screen
      title={t('placeholders.customerScan.title')}
      subtitle={t('placeholders.customerScan.description')}
      scroll={false}
      testID="customer-scan-screen"
    >
      <CodeScanPanel mode="customer" />
    </Screen>
  );
}

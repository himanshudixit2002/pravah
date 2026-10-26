import { useToast } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { CodeScanPanel } from '@/components/CodeScanPanel';
import { Screen } from '@/components/Screen';
import { type ScanResult } from '@/components/ScannerView';
import { useErrorMessage } from '@/hooks/useErrorMessage';
import { useContainer } from '@/providers/ContainerProvider';
import { useMode } from '@/providers/ModeProvider';

/**
 * Scan tab of business mode. Pravah links open at once; any other code is looked up in the
 * organization's catalog (barcode or SKU), which needs `product.view`. Voucher redemption arrives
 * with the business item.
 */
export default function BusinessScanScreen() {
  const { t } = useTranslation();
  const toast = useToast();
  const container = useContainer();
  const { actorContext } = useMode();
  const describeError = useErrorMessage();

  const lookUp = async (scan: ScanResult) => {
    const found = await container.catalog.lookupByBarcode.execute(
      { code: scan.data },
      actorContext(),
    );
    if (!found.ok) {
      container.haptics.play('scanRejected');
      toast.show({ id: 'scan-result', title: describeError(found.error).message, tone: 'danger' });
      return;
    }
    if (found.value === null) {
      container.haptics.play('scanRejected');
      toast.show({ id: 'scan-result', title: t('scanner.productNotFound'), tone: 'warning' });
      return;
    }
    container.haptics.play('scanAccepted');
    toast.show({
      id: 'scan-result',
      title: found.value.displayName,
      description: found.value.sku ?? found.value.barcode ?? undefined,
      tone: 'success',
    });
  };

  return (
    <Screen
      title={t('placeholders.businessScan.title')}
      subtitle={t('placeholders.businessScan.description')}
      scroll={false}
      testID="business-scan-screen"
    >
      <CodeScanPanel mode="business" onOtherCode={(scan) => void lookUp(scan)} />
    </Screen>
  );
}

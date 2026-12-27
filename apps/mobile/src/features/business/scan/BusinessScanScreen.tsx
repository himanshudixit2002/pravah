import { BottomSheet, Button, Input, useToast } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { CodeScanPanel } from '@/components/CodeScanPanel';
import { type ScanResult } from '@/components/ScannerView';
import { Screen } from '@/components/Screen';
import { useContainer } from '@/providers/ContainerProvider';
import { normalizeCode } from '../cart/cart';
import { useCatalogLookups } from '../catalog/use-catalog';
import { useBusinessErrorMessage } from '../data/errors';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { RedeemSheet } from './RedeemSheet';
import { classifyScan } from './scan-classifier';

/**
 * Scan tab of business mode: a customer's voucher QR opens the redemption check, an invoice QR of
 * this business opens the invoice, a product barcode opens its stock, and Pravah links open at
 * once (the shared scanner). A code can also be typed.
 */
export function BusinessScanScreen() {
  const { t } = useTranslation();
  const toast = useToast();
  const router = useRouter();
  const container = useContainer();
  const describeError = useBusinessErrorMessage();
  const { rewards, sales, inventory } = useBusinessServices();
  const { organizationId } = useBusinessSession();
  const lookups = useCatalogLookups();
  const [voucher, setVoucher] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');

  const resolve = async (data: string) => {
    const kind = classifyScan(data, {
      voucherCodeFromQr: rewards === null ? null : (data) => rewards.voucherCodeFromQr(data),
      invoiceFromQr: sales === null ? null : (data) => sales.invoiceFromQr(data),
      organizationId,
    });
    switch (kind.kind) {
      case 'voucher':
        container.haptics.play('scanAccepted');
        setVoucher(kind.code);
        return;
      case 'invoice':
        container.haptics.play('scanAccepted');
        router.push({
          pathname: '/manage/invoices/[invoiceId]',
          params: { invoiceId: kind.invoiceId },
        });
        return;
      case 'foreignInvoice':
        container.haptics.play('scanRejected');
        toast.show({
          id: 'scan-result',
          title: t('business.scan.foreignInvoice'),
          tone: 'warning',
        });
        return;
      case 'product': {
        const found = await lookups.byBarcode(kind.code);
        if (!found.ok) {
          container.haptics.play('scanRejected');
          toast.show({
            id: 'scan-result',
            title: describeError(found.error).message,
            tone: 'danger',
          });
          return;
        }
        if (found.value === null) {
          container.haptics.play('scanRejected');
          toast.show({ id: 'scan-result', title: t('scanner.productNotFound'), tone: 'warning' });
          return;
        }
        container.haptics.play('scanAccepted');
        if (inventory === null) {
          toast.show({
            id: 'scan-result',
            title: found.value.displayName,
            description: found.value.sku ?? found.value.barcode ?? undefined,
            tone: 'success',
          });
          return;
        }
        router.push({
          pathname: '/manage/stock/[productId]',
          params: { productId: found.value.productId, variantId: found.value.variantId },
        });
      }
    }
  };

  const handleScan = (scan: ScanResult) => {
    // The camera keeps reading while a sheet is open; one code at a time.
    if (voucher !== null || typing) return;
    void resolve(scan.data);
  };

  return (
    <Screen
      title={t('business.scan.title')}
      subtitle={t('business.scan.subtitle')}
      scroll={false}
      headerRight={
        <Button
          variant="ghost"
          size="sm"
          label={t('scanner.manualEntry')}
          onPress={() => {
            setTyping(true);
          }}
          testID="business-scan-type"
        />
      }
      testID="business-scan-screen"
    >
      <CodeScanPanel mode="business" onOtherCode={handleScan} />
      <RedeemSheet
        code={voucher}
        onClose={() => {
          setVoucher(null);
        }}
      />
      <BottomSheet
        open={typing}
        onClose={() => {
          setTyping(false);
        }}
        title={t('scanner.manualEntry')}
        snapPoints={[0.45]}
        closeLabel={t('common.close')}
      >
        <View className="gap-3">
          <Input
            label={t('business.scan.typedLabel')}
            value={typed}
            onChangeText={setTyped}
            autoCapitalize="characters"
            autoCorrect={false}
            testID="business-scan-typed"
          />
          <Button
            label={t('business.scan.typedSubmit')}
            fullWidth
            disabled={typed.trim() === ''}
            onPress={() => {
              const code = typed.trim();
              setTyping(false);
              setTyped('');
              // A typed code is a voucher when rewards is connected, otherwise a barcode or SKU.
              if (rewards !== null) setVoucher(normalizeCode(code));
              else void resolve(code);
            }}
          />
        </View>
      </BottomSheet>
    </Screen>
  );
}

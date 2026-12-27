import { Badge, ListItem, SectionHeader, Spinner, Text } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { ProductPicker } from '../catalog/ProductPicker';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { useBusinessErrorMessage } from '../data/errors';
import { quantityLabel } from '../data/format';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { useLowStock } from './use-stock';

/**
 * Stock check: find a product by name, SKU or barcode scan to see its stock at every branch and
 * adjust it, plus the branch's open low-stock list.
 */
export function StockScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const describeError = useBusinessErrorMessage();
  const { inventory } = useBusinessServices();
  const { branch, can } = useBusinessSession();
  const lowStock = useLowStock();
  const alerts = lowStock.data ?? [];

  const open = (productId: string, variantId: string | null) => {
    router.push({
      pathname: '/manage/stock/[productId]',
      params: variantId === null ? { productId } : { productId, variantId },
    });
  };

  return (
    <Screen
      title={t('business.stock.title')}
      subtitle={branch?.name ?? undefined}
      onBack={back}
      edges={['top', 'bottom']}
      testID="stock-screen"
    >
      {inventory === null ? (
        <UnavailableNotice description={t('business.unavailable.inventory')} />
      ) : null}
      {can('inventory.view') ? null : (
        <UnavailableNotice description={t('business.stock.notAllowed')} />
      )}
      <ProductPicker
        placeholder={t('business.picker.placeholder')}
        onPick={(snapshot) => {
          open(snapshot.productId, snapshot.variantId);
        }}
        testID="stock-picker"
      />
      {inventory === null ? null : (
        <View className="gap-2">
          <SectionHeader title={t('business.stock.lowStock')} count={alerts.length} />
          {lowStock.isPending ? <Spinner accessibilityLabel={t('common.loading')} /> : null}
          {lowStock.isError ? (
            <Text variant="caption" tone="danger" accessibilityRole="alert">
              {describeError(lowStock.error).message}
            </Text>
          ) : null}
          {lowStock.isSuccess && alerts.length === 0 ? (
            <Text variant="bodySm" tone="muted">
              {t('business.stock.noLowStock')}
            </Text>
          ) : null}
          <View accessibilityRole="list">
            {alerts.map((alert, index) => (
              <ListItem
                key={alert.id}
                title={
                  alert.variantName === null
                    ? alert.productName
                    : `${alert.productName} · ${alert.variantName}`
                }
                subtitle={t('business.stock.lowLine', {
                  onHand: quantityLabel(alert.onHand, alert.unit),
                  reorder: quantityLabel(
                    alert.reorderLevel ?? alert.reorderLevelAtAlert,
                    alert.unit,
                  ),
                })}
                trailing={
                  <Badge
                    label={
                      alert.onHand.startsWith('-') || /^0(?:\.0+)?$/.test(alert.onHand)
                        ? t('business.stock.out')
                        : t('business.stock.low')
                    }
                    tone="warning"
                    size="sm"
                  />
                }
                divider={index < alerts.length - 1}
                onPress={() => {
                  open(alert.productId, alert.variantId);
                }}
              />
            ))}
          </View>
        </View>
      )}
    </Screen>
  );
}

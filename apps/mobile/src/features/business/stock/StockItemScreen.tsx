import { type StockLevelDto } from '@pravah/inventory';
import { isUnitCode } from '@pravah/kernel';
import { Badge, BottomSheet, Button, Card, Divider, Text, useToast } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useContainer } from '@/providers/ContainerProvider';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { useBusinessErrorMessage } from '../data/errors';
import { quantityLabel } from '../data/format';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { AdjustStockForm } from './AdjustStockForm';
import { useAdjustStock, useProduct, useStockLevels } from './use-stock';

export interface StockItemScreenProps {
  readonly productId: string;
  /** The variant that was scanned or tapped, shown first. */
  readonly variantId: string | null;
}

/** One product's stock at every branch the member sees, with an adjustment per branch. */
export function StockItemScreen({ productId, variantId }: StockItemScreenProps) {
  const { t } = useTranslation();
  const back = useBack();
  const { inventory } = useBusinessServices();
  const product = useProduct(productId);
  const variants = (product.data?.variants ?? []).filter(
    (variant) => variant.isActive && variant.trackInventory,
  );
  const ordered = [
    ...variants.filter((variant) => variant.id === variantId),
    ...variants.filter((variant) => variant.id !== variantId),
  ];
  const levels = useStockLevels(
    productId,
    ordered.map((variant) => variant.id),
  );
  const [adjusting, setAdjusting] = useState<StockLevelDto | null>(null);

  const state = product.isPending
    ? ({ status: 'loading' } as const)
    : product.isError
      ? ({ status: 'error', error: product.error, onRetry: () => void product.refetch() } as const)
      : ({ status: 'ready' } as const);

  return (
    <Screen
      title={product.data?.name ?? t('business.stock.title')}
      onBack={back}
      edges={['top', 'bottom']}
      state={state}
      testID="stock-item-screen"
    >
      {inventory === null ? (
        <UnavailableNotice description={t('business.unavailable.inventory')} />
      ) : null}
      {product.isSuccess && ordered.length === 0 ? (
        <Text tone="muted">{t('business.stock.notTracked')}</Text>
      ) : null}
      {levels.isError ? (
        <Text variant="bodySm" tone="danger" accessibilityRole="alert">
          {t('business.stock.levelsFailed')}
        </Text>
      ) : null}
      {ordered.map((variant) => (
        <VariantCard
          key={variant.id}
          title={variant.name ?? product.data?.name ?? ''}
          sku={variant.sku}
          levels={(levels.data?.items ?? []).filter((level) => level.variantId === variant.id)}
          loading={levels.isPending && inventory !== null}
          onAdjust={setAdjusting}
        />
      ))}
      <AdjustSheet
        level={adjusting}
        onClose={() => {
          setAdjusting(null);
        }}
      />
    </Screen>
  );
}

function VariantCard({
  title,
  sku,
  levels,
  loading,
  onAdjust,
}: {
  readonly title: string;
  readonly sku: string | null;
  readonly levels: readonly StockLevelDto[];
  readonly loading: boolean;
  readonly onAdjust: (level: StockLevelDto) => void;
}) {
  const { t } = useTranslation();
  const { branches, can } = useBusinessSession();
  return (
    <Card variant="outline" padding="md">
      <View className="gap-3">
        <View className="gap-0.5">
          <Text variant="h4">{title}</Text>
          {sku === null ? null : (
            <Text variant="caption" tone="muted">
              {sku}
            </Text>
          )}
        </View>
        {loading ? (
          <Text variant="caption" tone="muted">
            {t('common.loading')}
          </Text>
        ) : null}
        {!loading && levels.length === 0 ? (
          <Text variant="bodySm" tone="muted">
            {t('business.stock.noStockYet')}
          </Text>
        ) : null}
        {levels.map((level, index) => (
          <View key={level.locationId} className="gap-2">
            {index > 0 ? <Divider /> : null}
            <View className="flex-row items-center justify-between gap-2">
              <Text variant="label" className="flex-1">
                {branches.find((branch) => branch.id === level.locationId)?.name ??
                  t('business.stock.otherBranch')}
              </Text>
              {level.isLow ? (
                <Badge label={t('business.stock.low')} tone="warning" size="sm" />
              ) : null}
            </View>
            <Text variant="bodySm" testID={`stock-level-${level.locationId}`}>
              {t('business.stock.levelLine', {
                onHand: quantityLabel(level.onHand, level.unit),
                available: quantityLabel(level.available, level.unit),
                reserved: quantityLabel(level.reserved, level.unit),
              })}
            </Text>
            {level.reorderLevel === null ? null : (
              <Text variant="caption" tone="muted">
                {t('business.stock.reorderAt', {
                  level: quantityLabel(level.reorderLevel, level.unit),
                })}
              </Text>
            )}
            {can('inventory.adjust') ? (
              <Button
                size="sm"
                variant="outline"
                label={t('business.stock.adjust')}
                onPress={() => {
                  onAdjust(level);
                }}
              />
            ) : null}
          </View>
        ))}
      </View>
    </Card>
  );
}

function AdjustSheet({
  level,
  onClose,
}: {
  readonly level: StockLevelDto | null;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <BottomSheet
      open={level !== null}
      onClose={onClose}
      title={t('business.stock.adjustTitle')}
      snapPoints={[0.85]}
      scrollable
      closeLabel={t('common.close')}
      testID="adjust-stock-sheet"
    >
      {level === null ? null : <AdjustBody key={level.locationId} level={level} onDone={onClose} />}
    </BottomSheet>
  );
}

function AdjustBody({
  level,
  onDone,
}: {
  readonly level: StockLevelDto;
  readonly onDone: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const container = useContainer();
  const describeError = useBusinessErrorMessage();
  const adjust = useAdjustStock();
  const [idempotencyKey] = useState(() => container.ids.next());
  return (
    <AdjustStockForm
      unit={isUnitCode(level.unit) ? level.unit : 'pcs'}
      onHand={level.onHand}
      submitting={adjust.isPending}
      errorMessage={adjust.isError ? describeError(adjust.error).message : null}
      onSubmit={(submission) => {
        adjust.mutate(
          { locationId: level.locationId, variantId: level.variantId, submission, idempotencyKey },
          {
            onSuccess: () => {
              container.haptics.play('actionConfirmed');
              toast.show({ title: t('business.stock.adjusted'), tone: 'success' });
              onDone();
            },
            onError: () => {
              container.haptics.play('actionFailed');
            },
          },
        );
      }}
    />
  );
}

import Ionicons from '@expo/vector-icons/Ionicons';
import { type ProductSearchHitDto, type ProductSnapshotDto } from '@pravah/catalog';
import {
  Button,
  IconButton,
  ListItem,
  Money,
  SearchBar,
  Spinner,
  Text,
  useTheme,
  useToast,
} from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type ScanResult } from '@/components/ScannerView';
import { useContainer } from '@/providers/ContainerProvider';
import { ScanSheet } from '../components/ScanSheet';
import { useBusinessErrorMessage } from '../data/errors';
import { useLocale } from '../data/format';
import { MIN_SEARCH_LENGTH, useCatalogLookups, useProductSearch } from './use-catalog';

export interface ProductPickerProps {
  readonly onPick: (snapshot: ProductSnapshotDto) => void;
  /** Shows "Add item manually" (bills); stock check leaves it out. */
  readonly onManual?: (() => void) | undefined;
  readonly placeholder: string;
  readonly testID?: string | undefined;
}

const VISIBLE_RESULTS = 8;

/**
 * Find a product by typing (name, SKU, barcode) or scanning its barcode; hands back the catalog
 * snapshot (price and tax facts). Used by the POS, the quick invoice and stock check.
 */
export function ProductPicker({ onPick, onManual, placeholder, testID }: ProductPickerProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const toast = useToast();
  const locale = useLocale();
  const container = useContainer();
  const describeError = useBusinessErrorMessage();
  const lookups = useCatalogLookups();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [resolving, setResolving] = useState<string | null>(null);
  const search = useProductSearch(query);
  const hits = search.data ?? [];
  const searching = query.trim().length >= MIN_SEARCH_LENGTH;

  const pickHit = async (hit: ProductSearchHitDto) => {
    setResolving(hit.variantId);
    const snapshot = await lookups.snapshotOf(hit);
    setResolving(null);
    if (!snapshot.ok) {
      toast.show({ title: describeError(snapshot.error).message, tone: 'danger' });
      return;
    }
    onPick(snapshot.value);
    setText('');
    setQuery('');
  };

  const pickScan = async (scan: ScanResult) => {
    const found = await lookups.byBarcode(scan.data);
    if (!found.ok) {
      container.haptics.play('scanRejected');
      toast.show({ title: describeError(found.error).message, tone: 'danger' });
      return;
    }
    if (found.value === null) {
      container.haptics.play('scanRejected');
      toast.show({ title: t('scanner.productNotFound'), tone: 'warning' });
      return;
    }
    container.haptics.play('scanAccepted');
    onPick(found.value);
  };

  return (
    <View className="gap-2" testID={testID}>
      <View className="flex-row items-center gap-2">
        <View className="flex-1">
          <SearchBar
            value={text}
            onChangeText={setText}
            onDebouncedChange={setQuery}
            placeholder={placeholder}
            loading={searching && search.isFetching}
            clearLabel={t('business.picker.clear')}
            accessibilityLabel={placeholder}
            testID={testID === undefined ? undefined : `${testID}-search`}
          />
        </View>
        <IconButton
          icon={
            <Ionicons name="barcode-outline" size={22} color={theme.colors.primaryForeground} />
          }
          accessibilityLabel={t('business.picker.scan')}
          variant="primary"
          onPress={() => {
            setScanning(true);
          }}
          testID={testID === undefined ? undefined : `${testID}-scan`}
        />
      </View>
      {searching && search.isError ? (
        <Text variant="caption" tone="danger" accessibilityRole="alert">
          {describeError(search.error).message}
        </Text>
      ) : null}
      {searching && search.isSuccess && hits.length === 0 ? (
        <Text variant="caption" tone="muted">
          {t('business.picker.noResults', { query: query.trim() })}
        </Text>
      ) : null}
      {hits.length > 0 ? (
        <View accessibilityRole="list">
          {hits.slice(0, VISIBLE_RESULTS).map((hit, index) => (
            <ListItem
              key={hit.variantId}
              title={hit.variantName === null ? hit.name : `${hit.name} · ${hit.variantName}`}
              subtitle={hit.sku ?? hit.barcode ?? undefined}
              divider={index < Math.min(hits.length, VISIBLE_RESULTS) - 1}
              trailing={
                resolving === hit.variantId ? (
                  <Spinner size="sm" accessibilityLabel={t('common.loading')} />
                ) : (
                  <Money value={hit.sellingPrice} locale={locale} variant="bodySm" />
                )
              }
              onPress={() => void pickHit(hit)}
              accessibilityHint={t('business.picker.addHint')}
            />
          ))}
        </View>
      ) : null}
      {onManual ? (
        <Button
          variant="ghost"
          size="sm"
          label={t('business.picker.manual')}
          leftIcon={<Ionicons name="create-outline" size={18} color={theme.colors.primary} />}
          onPress={onManual}
          testID={testID === undefined ? undefined : `${testID}-manual`}
        />
      ) : null}
      <ScanSheet
        open={scanning}
        title={t('business.picker.scanTitle')}
        onClose={() => {
          setScanning(false);
        }}
        onScan={(scan) => void pickScan(scan)}
        testID={testID === undefined ? undefined : `${testID}-scanner`}
      />
    </View>
  );
}

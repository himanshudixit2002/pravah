import { Button, Chip, EmptyState, SegmentedControl, Text, VoucherCard } from '@pravah/ui-native';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { type WalletItem, type WalletKind } from '../data/rewards';
import { cardStatusOf, useVoucherCardCopy } from './voucher-labels';
import {
  filterWallet,
  isExpiringSoon,
  walletBusinesses,
  walletCounts,
  WALLET_TABS,
  type WalletFilter,
  type WalletTab,
} from './wallet-filter';

export interface WalletListProps {
  readonly items: readonly WalletItem[];
  readonly nowMs: number;
  readonly filter: WalletFilter;
  readonly onFilterChange: (filter: WalletFilter) => void;
  /** Active items: the flippable card with the redemption QR on its back. */
  readonly renderActive: (item: WalletItem) => ReactNode;
  readonly onOpenItem: (item: WalletItem) => void;
}

const TAB_LABEL_KEYS = {
  active: 'customer.wallet.tabs.active',
  used: 'customer.wallet.tabs.used',
  expired: 'customer.wallet.tabs.expired',
} as const satisfies Record<WalletTab, string>;

const EMPTY_KEYS = {
  active: 'customer.wallet.empty.active',
  used: 'customer.wallet.empty.used',
  expired: 'customer.wallet.empty.expired',
} as const satisfies Record<WalletTab, string>;

/** The wallet: tabs with counts, business and type filters, then the cards of the chosen tab. */
export function WalletList({
  items,
  nowMs,
  filter,
  onFilterChange,
  renderActive,
  onOpenItem,
}: WalletListProps) {
  const { t } = useTranslation();
  const copy = useVoucherCardCopy();
  const counts = walletCounts(items, filter, nowMs);
  const businesses = walletBusinesses(items);
  const kinds = new Set(items.map((item) => item.kind));
  const visible = filterWallet(items, filter, nowMs);

  const kindChip = (kind: WalletKind | null, label: string) => (
    <Chip
      key={kind ?? 'all-kinds'}
      label={label}
      size="sm"
      selected={filter.kind === kind}
      onPress={() => {
        onFilterChange({ ...filter, kind });
      }}
    />
  );

  return (
    <View className="gap-4" testID="wallet-list">
      <SegmentedControl<WalletTab>
        accessibilityLabel={t('customer.wallet.tabsLabel')}
        value={filter.tab}
        onChange={(tab) => {
          onFilterChange({ ...filter, tab });
        }}
        options={WALLET_TABS.map((tab) => ({
          value: tab,
          label: t(TAB_LABEL_KEYS[tab]),
          badge: counts[tab] > 0 ? counts[tab] : undefined,
        }))}
      />
      {businesses.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="-mx-4"
          contentContainerClassName="gap-2 px-4"
          accessibilityLabel={t('customer.wallet.businessFilter')}
        >
          <Chip
            label={t('customer.wallet.allBusinesses')}
            size="sm"
            selected={filter.organizationId === null}
            onPress={() => {
              onFilterChange({ ...filter, organizationId: null });
            }}
          />
          {businesses.map((business) => (
            <Chip
              key={business.organizationId}
              label={business.name}
              size="sm"
              selected={filter.organizationId === business.organizationId}
              onPress={() => {
                onFilterChange({ ...filter, organizationId: business.organizationId });
              }}
            />
          ))}
        </ScrollView>
      ) : null}
      {kinds.size > 1 ? (
        <View className="flex-row gap-2" accessibilityLabel={t('customer.wallet.kindFilter')}>
          {kindChip(null, t('customer.wallet.allKinds'))}
          {kindChip('voucher', t('customer.wallet.kinds.voucher'))}
          {kindChip('coupon', t('customer.wallet.kinds.coupon'))}
        </View>
      ) : null}
      {visible.length === 0 ? (
        <EmptyState fill={false} title={t(EMPTY_KEYS[filter.tab])} />
      ) : (
        <View className="gap-4">
          {visible.map((item) => {
            const status = cardStatusOf(item, nowMs);
            if (status === 'active') {
              return (
                <View key={item.id} className="gap-1.5">
                  {renderActive(item)}
                  {isExpiringSoon(item, nowMs) ? (
                    <Text variant="caption" tone="warning">
                      {t('customer.wallet.expiringSoon')}
                    </Text>
                  ) : null}
                </View>
              );
            }
            return (
              <View key={item.id} className="gap-1">
                <VoucherCard
                  brandName={item.businessName}
                  title={item.title}
                  subtitle={item.subtitle ?? undefined}
                  code={item.code}
                  status={status}
                  statusLabels={copy.statusLabels}
                  flipHint={copy.flipHint}
                  termsTitle={copy.termsTitle}
                  terms={item.terms ?? undefined}
                />
                <Button
                  variant="link"
                  size="sm"
                  label={t('customer.wallet.details')}
                  accessibilityHint={item.title}
                  onPress={() => {
                    onOpenItem(item);
                  }}
                />
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

import Ionicons from '@expo/vector-icons/Ionicons';
import { Badge, Button, IconButton, useTheme, useToast } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useContainer } from '@/providers/ContainerProvider';
import { BillEditor } from '../cart/BillEditor';
import { usePosCart } from '../cart/cart-state';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { formatTime, useLocale } from '../data/format';
import { useBusinessSession } from '../session/BusinessSession';
import { PaymentSheet } from './PaymentSheet';
import { useHeldCarts, useHoldCart } from './use-held-carts';

/**
 * Billing tab: the point of sale. Build the bill (search, scan, manual items, discounts, codes),
 * take a split payment, park a bill for later, or switch to a quick invoice for a known customer.
 * The bill survives moving between tabs (`PosCartProvider`).
 */
export function PosScreen() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const locale = useLocale();
  const container = useContainer();
  const controller = usePosCart();
  const { branch, branchesStatus, timezone, can } = useBusinessSession();
  const held = useHeldCarts();
  const hold = useHoldCart();
  const [paying, setPaying] = useState(false);
  const { cart, totals } = controller;
  const heldCount = held.data?.length ?? 0;

  const park = () => {
    const label =
      cart.customer?.name ??
      t('business.held.defaultLabel', {
        time: formatTime(container.clock.now().toISOString(), locale, timezone),
      });
    hold.mutate(
      { cart, label },
      {
        onSuccess: () => {
          controller.dispatch({ type: 'clear' });
          toast.show({ title: t('business.held.parked', { label }), tone: 'success' });
        },
      },
    );
  };

  return (
    <Screen
      title={t('business.pos.title')}
      subtitle={branch?.name ?? undefined}
      headerRight={
        <View className="flex-row items-center gap-1">
          <View>
            <IconButton
              icon={<Ionicons name="albums-outline" size={22} color={theme.colors.foreground} />}
              accessibilityLabel={t('business.held.open', { total: heldCount })}
              variant="ghost"
              onPress={() => {
                router.push('/manage/held-carts');
              }}
              testID="pos-held-carts"
            />
            {heldCount > 0 ? (
              <Badge
                label={String(heldCount)}
                tone="accent"
                variant="solid"
                size="sm"
                className="absolute -top-1 -right-1"
              />
            ) : null}
          </View>
          <IconButton
            icon={<Ionicons name="wallet-outline" size={22} color={theme.colors.foreground} />}
            accessibilityLabel={t('business.cashClose.title')}
            variant="ghost"
            onPress={() => {
              router.push('/manage/cash-close');
            }}
            testID="pos-cash-close"
          />
        </View>
      }
      testID="billing-screen"
    >
      {branch === null && branchesStatus !== 'pending' ? (
        <UnavailableNotice description={t('business.pos.noBranch')} />
      ) : null}
      {can('pos.use') ? null : <UnavailableNotice description={t('business.pos.notAllowed')} />}
      <BillEditor controller={controller} allowCodes testID="pos-bill" />
      <View className="gap-2">
        <Button
          label={
            totals?.ok === true
              ? t('business.pos.charge', { amount: totals.value.payable.format({ locale }) })
              : t('business.pos.chargeEmpty')
          }
          size="lg"
          fullWidth
          disabled={totals?.ok !== true}
          onPress={() => {
            setPaying(true);
          }}
          testID="pos-charge"
        />
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Button
              variant="outline"
              label={t('business.held.park')}
              fullWidth
              disabled={cart.lines.length === 0}
              loading={hold.isPending}
              onPress={park}
              testID="pos-park"
            />
          </View>
          <View className="flex-1">
            <Button
              variant="outline"
              label={t('business.quickInvoice.open')}
              fullWidth
              onPress={() => {
                router.push('/manage/quick-invoice');
              }}
              testID="pos-quick-invoice"
            />
          </View>
        </View>
      </View>
      {totals?.ok === true ? (
        <PaymentSheet
          open={paying}
          onClose={() => {
            setPaying(false);
          }}
          controller={controller}
          totals={totals.value}
        />
      ) : null}
    </Screen>
  );
}

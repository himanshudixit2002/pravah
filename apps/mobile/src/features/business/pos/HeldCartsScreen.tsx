import { Button, Card, Money, Text, useToast } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { usePosCart } from '../cart/cart-state';
import { itemCount } from '../cart/cart';
import { priceCart } from '../cart/pricing';
import { formatTime, useLocale } from '../data/format';
import { useBusinessSession } from '../session/BusinessSession';
import { type HeldCart } from './held-carts';
import { useHeldCarts, useHoldCart, useRemoveHeldCart } from './use-held-carts';

/**
 * Bills parked at this counter. Resuming one brings it back to the POS; a bill already in
 * progress is parked in its place, so nothing is lost by switching.
 */
export function HeldCartsScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const toast = useToast();
  const locale = useLocale();
  const { timezone } = useBusinessSession();
  const controller = usePosCart();
  const held = useHeldCarts();
  const hold = useHoldCart();
  const remove = useRemoveHeldCart();
  const carts = held.data ?? [];

  const resume = async (entry: HeldCart) => {
    if (controller.cart.lines.length > 0) {
      await hold.mutateAsync({
        cart: controller.cart,
        label: controller.cart.customer?.name ?? t('business.held.swappedLabel'),
      });
    }
    await remove.mutateAsync(entry.id);
    controller.dispatch({ type: 'replace', cart: entry.cart });
    toast.show({ title: t('business.held.resumed', { label: entry.label }), tone: 'success' });
    back();
  };

  return (
    <Screen
      title={t('business.held.title')}
      subtitle={t('business.held.subtitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={
        held.isPending
          ? { status: 'loading' }
          : carts.length === 0
            ? {
                status: 'empty',
                title: t('business.held.emptyTitle'),
                description: t('business.held.emptyDescription'),
              }
            : { status: 'ready' }
      }
      testID="held-carts-screen"
    >
      {carts.map((entry) => {
        const totals = priceCart(entry.cart);
        return (
          <Card key={entry.id} variant="outline" padding="md" testID={`held-cart-${entry.id}`}>
            <View className="gap-3">
              <View className="flex-row items-start justify-between gap-3">
                <View className="flex-1 gap-0.5">
                  <Text variant="h4" numberOfLines={1}>
                    {entry.label}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {t('business.held.meta', {
                      items: itemCount(entry.cart),
                      time: formatTime(entry.heldAt, locale, timezone),
                    })}
                  </Text>
                </View>
                {totals.ok ? <Money value={totals.value.grandTotal} locale={locale} /> : null}
              </View>
              <View className="flex-row gap-2">
                <Button
                  variant="ghost"
                  label={t('business.held.discard')}
                  onPress={() => {
                    remove.mutate(entry.id);
                  }}
                />
                <View className="flex-1">
                  <Button
                    label={t('business.held.resume')}
                    fullWidth
                    loading={remove.isPending || hold.isPending}
                    onPress={() => void resume(entry)}
                    testID={`held-cart-${entry.id}-resume`}
                  />
                </View>
              </View>
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}

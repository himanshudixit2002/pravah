import { Button, Card, EmptyState, IconButton, Image, Money, Stepper, Text, useTheme } from '@pravah/ui-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { cartSubtotal, MAX_LINE_QUANTITY, setQuantity } from '@/features/customer/cart/cart';
import { useCart } from '@/features/customer/cart/use-cart';
import { useFormatters } from '@/features/customer/shared/use-formatters';

const THUMB = 48;

/** The cart sheet: one block per business (each becomes its own order), quantities, checkout. */
export default function CartSheet() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const router = useRouter();
  const fmt = useFormatters();
  const { cart, store } = useCart();

  return (
    <ScrollView contentContainerClassName="gap-4 p-4" testID="cart-sheet">
      <Text variant="h3">{t('customer.cart.title')}</Text>
      {cart.carts.length === 0 ? (
        <EmptyState
          fill={false}
          title={t('customer.cart.emptyTitle')}
          description={t('customer.cart.emptyDescription')}
          action={{
            label: t('customer.cart.browse'),
            onPress: () => {
              router.replace('/search');
            },
          }}
        />
      ) : (
        cart.carts.map((business) => (
          <Card key={business.organizationId} variant="outline" padding="md">
            <View className="gap-3">
              <Text variant="h4">{business.businessName}</Text>
              {business.lines.map((line) => (
                <View key={line.variantId} className="flex-row items-center gap-3">
                  <Image
                    source={line.imageUrl}
                    radius={8}
                    style={{ width: THUMB, height: THUMB }}
                    accessibilityLabel=""
                    fallback={<View className="flex-1 bg-muted dark:bg-muted-dark" />}
                  />
                  <View className="flex-1 gap-0.5">
                    <Text variant="label" numberOfLines={2}>
                      {line.variantName === null ? line.name : `${line.name} · ${line.variantName}`}
                    </Text>
                    <Money value={line.unitPrice} locale={fmt.locale} variant="caption" tone="muted" weight="regular" />
                  </View>
                  <Stepper
                    value={line.quantity}
                    min={1}
                    max={MAX_LINE_QUANTITY}
                    size="sm"
                    onChange={(quantity) => {
                      store.update((state) => setQuantity(state, business.organizationId, line.variantId, quantity));
                    }}
                    decrementLabel={t('customer.cart.decrease', { item: line.name })}
                    incrementLabel={t('customer.cart.increase', { item: line.name })}
                    accessibilityLabel={t('customer.cart.quantity', { item: line.name })}
                  />
                  <IconButton
                    icon={<Ionicons name="trash-outline" size={18} color={theme.colors.destructive} />}
                    accessibilityLabel={t('customer.cart.remove', { item: line.name })}
                    variant="ghost"
                    size="sm"
                    onPress={() => {
                      store.update((state) => setQuantity(state, business.organizationId, line.variantId, 0));
                    }}
                  />
                </View>
              ))}
              <View className="flex-row items-center justify-between">
                <Text tone="muted">{t('customer.cart.subtotal')}</Text>
                <Money value={cartSubtotal(business)} locale={fmt.locale} />
              </View>
              <Button
                label={business.orderingMode === 'enquiry' ? t('customer.cart.enquire') : t('customer.cart.checkout')}
                onPress={() => {
                  router.push({
                    pathname: '/purchases/checkout',
                    params: { organizationId: business.organizationId },
                  });
                }}
                fullWidth
                testID={`cart-checkout-${business.businessSlug}`}
              />
            </View>
          </Card>
        ))
      )}
    </ScrollView>
  );
}

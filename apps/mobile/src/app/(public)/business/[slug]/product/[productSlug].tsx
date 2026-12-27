import { Badge, Button, Chip, ListItem, Money, Stepper, Text, useToast } from '@pravah/ui-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { useContainer } from '@/providers/ContainerProvider';
import { addToCart, MAX_LINE_QUANTITY } from '@/features/customer/cart/cart';
import { useCart } from '@/features/customer/cart/use-cart';
import { ProductGallery } from '@/features/customer/marketplace/ProductGallery';
import { useProduct } from '@/features/customer/marketplace/use-marketplace';
import { ReviewsSummary } from '@/features/customer/reviews/ReviewsSummary';
import { Section } from '@/features/customer/shared/components/Section';
import { discountPercent } from '@/features/customer/shared/format';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useFormatters } from '@/features/customer/shared/use-formatters';
import { useViewer } from '@/features/customer/shared/use-viewer';

/** Product detail: gallery, variants, price, add to cart (or enquiry) and reviews. */
export default function ProductScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const toast = useToast();
  const container = useContainer();
  const fmt = useFormatters();
  const viewer = useViewer();
  const { slug, productSlug } = useLocalSearchParams<{ slug: string; productSlug: string }>();
  const product = useProduct(slug, productSlug);
  const { store } = useCart();
  const stateOf = useScreenStateOf();
  const [variantId, setVariantId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const data = product.query.data;
  const variant =
    data?.variants.find((item) => item.variantId === variantId) ??
    data?.variants.find((item) => item.available) ??
    data?.variants[0] ??
    null;
  const discount = variant === null ? null : discountPercent(variant.price, variant.mrp);
  const enquiry = data?.orderingMode === 'enquiry';

  const add = () => {
    if (data === undefined || variant === null) return;
    if (!viewer.signedIn) {
      router.push('/sign-in');
      return;
    }
    store.update((state) =>
      addToCart(
        state,
        {
          organizationId: data.organizationId,
          businessSlug: data.businessSlug,
          businessName: data.businessName,
          orderingMode: data.orderingMode,
        },
        {
          variantId: variant.variantId,
          productId: data.productId,
          productSlug: data.slug,
          name: data.name,
          variantName: variant.name,
          imageUrl: data.images[0] ?? null,
          unitPrice: variant.price,
        },
        quantity,
      ),
    );
    container.haptics.play('actionConfirmed');
    toast.show({
      id: 'cart',
      title: enquiry ? t('public.product.addedToEnquiry') : t('public.product.added'),
      tone: 'success',
      action: {
        label: t('public.product.viewCart'),
        onPress: () => {
          router.push('/purchases/cart');
        },
      },
    });
  };

  return (
    <Screen
      title={data?.name ?? t('public.product.title')}
      subtitle={data?.businessName}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(product.query, {
        available: product.available,
        unavailableDescription: t('public.unavailable.product'),
        skeleton: <DetailSkeleton />,
      })}
      refreshing={product.query.isRefetching}
      onRefresh={product.available ? () => void product.query.refetch() : undefined}
      testID="product-screen"
    >
      {data ? (
        <View className="gap-5">
          <ProductGallery images={data.images} name={data.name} />
          <View className="gap-2">
            {data.categoryLabel !== null ? (
              <Text variant="caption" tone="muted">
                {data.categoryLabel}
              </Text>
            ) : null}
            <Text variant="h2">{data.name}</Text>
            {variant !== null ? (
              <View className="flex-row flex-wrap items-baseline gap-2">
                <Money value={variant.price} locale={fmt.locale} variant="h3" />
                {variant.mrp !== null && discount !== null ? (
                  <>
                    <Text tone="muted" style={{ textDecorationLine: 'line-through' }}>
                      {fmt.money(variant.mrp)}
                    </Text>
                    <Badge label={t('public.product.off', { n: discount })} tone="success" size="sm" />
                  </>
                ) : null}
              </View>
            ) : null}
            <Text variant="caption" tone="muted">
              {t('public.product.perUnit', { unit: data.unit })}
            </Text>
          </View>

          {data.variants.length > 1 ? (
            <View className="gap-2">
              <Text variant="label">{t('public.product.options')}</Text>
              <View className="flex-row flex-wrap gap-2">
                {data.variants.map((item) => (
                  <Chip
                    key={item.variantId}
                    label={item.name ?? data.name}
                    selected={variant?.variantId === item.variantId}
                    disabled={!item.available}
                    onPress={() => {
                      setVariantId(item.variantId);
                    }}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {variant !== null && !variant.available ? (
            <Text tone="danger">{t('public.product.outOfStock')}</Text>
          ) : (
            <View className="flex-row items-center gap-3">
              <Stepper
                value={quantity}
                min={1}
                max={MAX_LINE_QUANTITY}
                onChange={setQuantity}
                accessibilityLabel={t('customer.cart.quantity', { item: data.name })}
                incrementLabel={t('customer.cart.increase', { item: data.name })}
                decrementLabel={t('customer.cart.decrease', { item: data.name })}
              />
              <Button
                label={
                  !viewer.signedIn
                    ? t('public.product.signInToOrder')
                    : enquiry
                      ? t('public.product.addToEnquiry')
                      : t('public.product.addToCart')
                }
                onPress={add}
                disabled={variant === null}
                containerStyle={{ flex: 1 }}
                testID="product-add"
              />
            </View>
          )}

          <ListItem
            title={data.businessName}
            subtitle={t('public.product.soldBy')}
            onPress={() => {
              router.push({ pathname: '/business/[slug]', params: { slug: data.businessSlug } });
            }}
            divider
          />

          {data.description !== null ? (
            <Section title={t('public.product.about')}>
              <Text>{data.description}</Text>
            </Section>
          ) : null}

          <Section title={t('public.product.reviews')}>
            <ReviewsSummary
              subjectType="product"
              subjectId={data.productId}
              onSeeAll={null}
              onWrite={
                viewer.signedIn
                  ? () => {
                      router.push({
                        pathname: '/profile/reviews/new',
                        params: {
                          subjectType: 'product',
                          subjectId: data.productId,
                          organizationId: data.organizationId,
                          name: data.name,
                        },
                      });
                    }
                  : null
              }
            />
          </Section>
        </View>
      ) : null}
    </Screen>
  );
}

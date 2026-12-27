import { DomainError } from '@pravah/kernel';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
  SectionHeader,
  SegmentedControl,
  Text,
  TextArea,
} from '@pravah/ui-native';
import * as WebBrowser from 'expo-web-browser';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useContainer } from '@/providers/ContainerProvider';
import { useProfile } from '@/features/customer/account/use-account';
import { cartFor, clearBusiness } from '@/features/customer/cart/cart';
import { useCart } from '@/features/customer/cart/use-cart';
import { buildPlaceOrder, checkoutLines, paymentModeFor, type CheckoutProblems } from '@/features/customer/checkout/checkout-model';
import { PaymentSheet } from '@/features/customer/checkout/PaymentSheet';
import {
  useCartQuote,
  useCompleteMockPayment,
  useDeliverySlots,
  usePlaceOrder,
} from '@/features/customer/checkout/use-checkout';
import { type FulfilmentChoice, type PlacedOrder } from '@/features/customer/data/checkout';
import { type DeliverySlot } from '@/features/customer/data/purchases';
import { useStorefront } from '@/features/customer/marketplace/use-marketplace';
import { EMPTY_ADDRESS, type AddressDraft } from '@/features/customer/shared/address';
import { AddressFields } from '@/features/customer/shared/components/AddressFields';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { useCustomerErrorMessage } from '@/features/customer/shared/use-customer-error';
import { useFormatters } from '@/features/customer/shared/use-formatters';

const NO_PROBLEMS: CheckoutProblems = { address: {}, slot: false, name: false };

/**
 * Checkout for one business's cart: pickup or delivery, address and slot, server-priced totals,
 * then the order (an enquiry, pay at store / on delivery, or pay online through the gateway).
 */
export default function CheckoutScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const container = useContainer();
  const fmt = useFormatters();
  const describe = useCustomerErrorMessage();
  const { organizationId = '' } = useLocalSearchParams<{ organizationId?: string }>();
  const { cart, store } = useCart();
  const business = cartFor(cart, organizationId);
  const storefront = useStorefront(business?.businessSlug ?? '');
  const profile = useProfile();
  const slots = useDeliverySlots(organizationId);
  const place = usePlaceOrder();
  const pay = useCompleteMockPayment();
  const pickupAvailable = storefront.query.data?.pickupAvailable ?? true;
  const deliveryAvailable = storefront.query.data?.deliveryAvailable ?? true;
  const [fulfilment, setFulfilment] = useState<FulfilmentChoice | null>(null);
  const choice: FulfilmentChoice = fulfilment ?? (pickupAvailable ? 'pickup' : 'delivery');
  const [address, setAddress] = useState<AddressDraft>(EMPTY_ADDRESS);
  const [slot, setSlot] = useState<DeliverySlot | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [problems, setProblems] = useState<CheckoutProblems>(NO_PROBLEMS);
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);
  // One key per checkout visit: a retried tap or a lost response never creates a second order.
  const [idempotencyKey] = useState(() => container.ids.next());
  const customerName = name ?? profile.data?.displayName ?? '';
  const slotOptions = slots.query.data;

  const quote = useCartQuote(
    business === null
      ? null
      : {
          organizationId: business.organizationId,
          fulfilment: choice,
          paymentMode: paymentModeFor(business.orderingMode, choice),
          lines: checkoutLines(business),
          deliveryAddress: null,
          deliverySlot: null,
        },
  );

  const openOrder = (orderId: string) => {
    router.dismissTo({ pathname: '/purchases/orders/[orderId]', params: { orderId } });
  };

  const finish = (result: PlacedOrder) => {
    store.update((state) => clearBusiness(state, result.order.organizationId));
    openOrder(result.order.id);
  };

  const submit = () => {
    if (business === null) return;
    const order = buildPlaceOrder(
      business,
      {
        fulfilment: choice,
        address,
        slot,
        slotRequired: slotOptions?.required ?? false,
        customerName,
        notes,
      },
      idempotencyKey,
    );
    if (!order.ok) {
      setProblems(order.problems);
      return;
    }
    setProblems(NO_PROBLEMS);
    place.mutate(order.value, {
      onSuccess: (result) => {
        if (result.payment === null) finish(result);
        else setPlaced(result);
      },
    });
  };

  if (business === null) {
    return (
      <Screen title={t('customer.checkout.title')} onBack={back} edges={['top', 'bottom']} testID="checkout-screen">
        <EmptyState fill={false} title={t('customer.cart.emptyTitle')} description={t('customer.cart.emptyDescription')} />
      </Screen>
    );
  }

  const paymentMode = paymentModeFor(business.orderingMode, choice);
  const submitLabel =
    paymentMode === 'enquiry'
      ? t('customer.checkout.sendEnquiry')
      : paymentMode === 'pay_online'
        ? t('customer.checkout.payAndOrder')
        : t('customer.checkout.placeOrder');

  return (
    <Screen
      title={t('customer.checkout.title')}
      subtitle={business.businessName}
      onBack={back}
      edges={['top', 'bottom']}
      testID="checkout-screen"
    >
      {pickupAvailable && deliveryAvailable ? (
        <SegmentedControl<FulfilmentChoice>
          accessibilityLabel={t('customer.checkout.fulfilment')}
          value={choice}
          onChange={setFulfilment}
          options={[
            { value: 'pickup', label: t('customer.checkout.pickup') },
            { value: 'delivery', label: t('customer.checkout.delivery') },
          ]}
        />
      ) : (
        <Text tone="muted">
          {choice === 'pickup' ? t('customer.checkout.pickupOnly') : t('customer.checkout.deliveryOnly')}
        </Text>
      )}

      <Input
        label={t('customer.checkout.name')}
        value={customerName}
        onChangeText={setName}
        autoComplete="name"
        errorText={problems.name ? t('customer.address.errors.nameRequired') : undefined}
      />

      {choice === 'delivery' ? (
        <View className="gap-3">
          <SectionHeader title={t('customer.checkout.address')} />
          <AddressFields value={address} onChange={setAddress} errors={problems.address} />
          {slotOptions?.enabled === true ? (
            <View className="gap-2">
              <SectionHeader title={t('customer.checkout.slot')} />
              {slotOptions.slots.length === 0 ? (
                <Text tone="muted">{t('customer.checkout.noSlots')}</Text>
              ) : (
                <View className="flex-row flex-wrap gap-2">
                  {slotOptions.slots.map((offered) => {
                    const selected =
                      slot !== null &&
                      slot.date === offered.date &&
                      slot.start === offered.start &&
                      slot.end === offered.end;
                    return (
                      <Chip
                        key={`${offered.date}-${offered.start}`}
                        label={t('customer.checkout.slotLabel', {
                          date: fmt.calendarDate(offered.date),
                          start: fmt.timeOfDay(offered.start),
                          end: fmt.timeOfDay(offered.end),
                        })}
                        selected={selected}
                        disabled={offered.remaining === 0}
                        onPress={() => {
                          setSlot({ date: offered.date, start: offered.start, end: offered.end });
                        }}
                      />
                    );
                  })}
                </View>
              )}
              {problems.slot ? (
                <Text variant="caption" tone="danger">
                  {t('customer.errors.orderSlotRequired')}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      <TextArea
        label={t('customer.checkout.notes')}
        placeholder={t('customer.checkout.notesPlaceholder')}
        value={notes}
        onChangeText={setNotes}
        maxLength={1000}
        minRows={2}
      />

      <Card variant="outline" padding="md">
        <View className="gap-1.5">
          {business.lines.map((line) => (
            <View key={line.variantId} className="flex-row justify-between gap-3">
              <Text variant="bodySm" className="flex-1" numberOfLines={1}>
                {`${line.quantity} × ${line.name}`}
              </Text>
              <Text variant="bodySm">{fmt.money(line.unitPrice)}</Text>
            </View>
          ))}
          {quote.query.data ? (
            <>
              <QuoteRow label={t('customer.orders.subtotal')} value={fmt.money(quote.query.data.subtotal)} />
              <QuoteRow label={t('customer.orders.tax')} value={fmt.money(quote.query.data.tax)} />
              {quote.query.data.deliveryFee.amount !== '0' ? (
                <QuoteRow label={t('customer.orders.deliveryFee')} value={fmt.money(quote.query.data.deliveryFee)} />
              ) : null}
              <QuoteRow label={t('customer.orders.total')} value={fmt.money(quote.query.data.total)} strong />
              {quote.query.data.issue !== null ? (
                <Text variant="bodySm" tone="danger" accessibilityRole="alert">
                  {
                    describe(
                      new DomainError({
                        code: quote.query.data.issue.code,
                        message: quote.query.data.issue.message,
                      }),
                    ).message
                  }
                </Text>
              ) : null}
            </>
          ) : (
            <Text variant="caption" tone="muted">
              {quote.available ? t('customer.checkout.pricing') : t('customer.unavailable.checkout')}
            </Text>
          )}
        </View>
      </Card>

      <InlineError error={place.error === null ? null : describe(place.error)} />
      <Button
        label={submitLabel}
        loading={place.isPending}
        disabled={!quote.available || quote.query.data?.orderable === false}
        onPress={submit}
        fullWidth
        size="lg"
        testID="checkout-submit"
      />

      <PaymentSheet
        checkout={placed?.payment ?? null}
        submitting={pay.isPending}
        onClose={() => {
          if (placed !== null) openOrder(placed.order.id);
        }}
        onMockOutcome={(outcome) => {
          const payment = placed?.payment;
          if (placed === null || payment == null) return;
          const result = placed;
          pay.mutate(
            { paymentId: payment.paymentId, outcome },
            {
              onSettled: () => {
                finish(result);
              },
            },
          );
        }}
        onPayOnWeb={() => {
          if (placed === null) return;
          const result = placed;
          void WebBrowser.openBrowserAsync(
            `${container.env.EXPO_PUBLIC_APP_URL.replace(/\/+$/, '')}/account/orders/${result.order.id}`,
          ).then(() => {
            finish(result);
          });
        }}
      />
    </Screen>
  );
}

function QuoteRow({
  label,
  value,
  strong = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly strong?: boolean;
}) {
  return (
    <View className="flex-row justify-between">
      <Text variant="bodySm" weight={strong ? 'bold' : 'regular'} tone={strong ? 'default' : 'muted'}>
        {label}
      </Text>
      <Text variant="bodySm" weight={strong ? 'bold' : 'regular'}>
        {value}
      </Text>
    </View>
  );
}

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DomainFailure, unwrapAsync } from '@/lib/errors';
import { useContainer } from '@/providers/ContainerProvider';
import {
  type CartQuote,
  type CartQuoteInput,
  type DeliverySlotOptions,
  type PaymentOutcome,
  type PlaceOrderInput,
  type PlacedOrder,
} from '../data/checkout';
import { useCustomerSources } from '../data/CustomerSourcesProvider';
import { CustomerErrors } from '../data/errors';
import { customerKeys } from '../data/query-keys';
import { useSourceQuery, type SourcedQuery } from '../data/use-source-query';
import { useViewer } from '../shared/use-viewer';

function unavailable(): Promise<never> {
  return Promise.reject(new DomainFailure(CustomerErrors.SourceUnavailable()));
}

export function useDeliverySlots(organizationId: string): SourcedQuery<DeliverySlotOptions> {
  const { checkout } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: checkout,
    queryKey: customerKeys.orders.slots(organizationId),
    run: (source) => unwrapAsync(source.listDeliverySlots({ organizationId }, viewer.actor())),
    enabled: viewer.signedIn && organizationId !== '',
    persist: false,
  });
}

/** Server-priced totals of the cart as configured (tax, delivery fee, the first blocking issue). */
export function useCartQuote(input: CartQuoteInput | null): SourcedQuery<CartQuote> {
  const { checkout } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: checkout,
    queryKey: customerKeys.orders.quote(viewer.key, JSON.stringify(input)),
    run: (source) =>
      input === null ? unavailable() : unwrapAsync(source.quoteCart(input, viewer.actor())),
    enabled: viewer.signedIn && input !== null,
    persist: false,
    staleTime: 15_000,
  });
}

export function usePlaceOrder() {
  const { checkout } = useCustomerSources();
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PlaceOrderInput): Promise<PlacedOrder> =>
      checkout === null ? unavailable() : unwrapAsync(checkout.placeOrder(input, viewer.actor())),
    onSuccess: () => {
      container.haptics.play('actionConfirmed');
      void queryClient.invalidateQueries({ queryKey: customerKeys.orders.all });
    },
    onError: () => {
      container.haptics.play('actionFailed');
    },
  });
}

/** Reports the test payment sheet's choice for the mock gateway (no Razorpay key configured). */
export function useCompleteMockPayment() {
  const { checkout } = useCustomerSources();
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { readonly paymentId: string; readonly outcome: PaymentOutcome }) =>
      checkout === null ? unavailable() : unwrapAsync(checkout.completeMockPayment(input, viewer.actor())),
    onSuccess: (result) => {
      container.haptics.play(result.outcome === 'captured' ? 'actionConfirmed' : 'actionFailed');
      void queryClient.invalidateQueries({ queryKey: customerKeys.orders.all });
    },
  });
}

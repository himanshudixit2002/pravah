import { type BusinessCart } from '../cart/cart';
import {
  type AddressInput,
  type CheckoutLineInput,
  type FulfilmentChoice,
  type PlaceOrderInput,
} from '../data/checkout';
import { type OrderingMode } from '../data/marketplace';
import { type DeliverySlot, type PaymentMode } from '../data/purchases';
import { validateAddress, type AddressDraft, type AddressErrors } from '../shared/address';

/**
 * How the customer pays, from the storefront's ordering mode (marketplace) and the fulfilment
 * chosen at checkout (orders-fulfillment `PAYMENT_MODES`).
 */
export function paymentModeFor(mode: OrderingMode, fulfilment: FulfilmentChoice): PaymentMode {
  switch (mode) {
    case 'enquiry':
      return 'enquiry';
    case 'pay_online':
      return 'pay_online';
    case 'pay_at_store_or_delivery':
      return fulfilment === 'pickup' ? 'pay_at_store' : 'pay_on_delivery';
  }
}

export function checkoutLines(cart: BusinessCart): CheckoutLineInput[] {
  return cart.lines.map((line) => ({
    variantId: line.variantId,
    quantity: String(line.quantity),
    expectedUnitPrice: line.unitPrice,
  }));
}

export interface CheckoutDraft {
  readonly fulfilment: FulfilmentChoice;
  readonly address: AddressDraft;
  readonly slot: DeliverySlot | null;
  readonly slotRequired: boolean;
  readonly customerName: string;
  readonly notes: string;
}

export interface CheckoutProblems {
  readonly address: AddressErrors;
  readonly slot: boolean;
  readonly name: boolean;
}

const NOTES_MAX = 1000;

/** The order to place, or what still needs fixing (address, slot, name). */
export function buildPlaceOrder(
  cart: BusinessCart,
  draft: CheckoutDraft,
  idempotencyKey: string,
):
  | { readonly ok: true; readonly value: PlaceOrderInput }
  | { readonly ok: false; readonly problems: CheckoutProblems } {
  const name = draft.customerName.trim();
  let deliveryAddress: AddressInput | null = null;
  let addressErrors: AddressErrors = {};
  if (draft.fulfilment === 'delivery') {
    const address = validateAddress(draft.address);
    if (address.ok) {
      deliveryAddress = {
        ...address.value,
        landmark: null,
        stateCode: null,
        latitude: null,
        longitude: null,
      };
    } else {
      addressErrors = address.errors;
    }
  }
  const slotMissing = draft.fulfilment === 'delivery' && draft.slotRequired && draft.slot === null;
  if (name === '' || slotMissing || Object.keys(addressErrors).length > 0) {
    return { ok: false, problems: { address: addressErrors, slot: slotMissing, name: name === '' } };
  }
  const notes = draft.notes.trim().slice(0, NOTES_MAX);
  return {
    ok: true,
    value: {
      organizationId: cart.organizationId,
      fulfilment: draft.fulfilment,
      paymentMode: paymentModeFor(cart.orderingMode, draft.fulfilment),
      lines: checkoutLines(cart),
      deliveryAddress,
      deliverySlot: draft.fulfilment === 'delivery' ? draft.slot : null,
      notes: notes === '' ? null : notes,
      customerName: name,
      idempotencyKey,
    },
  };
}

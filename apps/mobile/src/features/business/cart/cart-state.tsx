import { type DomainError, type Quantity, type Result } from '@pravah/kernel';
import { createContext, use, useReducer, type ReactNode } from 'react';
import { useContainer } from '@/providers/ContainerProvider';
import {
  addItem,
  applyCode,
  emptyCart,
  removeCode,
  removeLine,
  setBillDiscount,
  setCustomer,
  setLineDiscount,
  setNote,
  setQuantity,
  type AppliedCode,
  type Cart,
  type CartCustomer,
  type CartDiscount,
  type CartItem,
} from './cart';
import { priceCart, type CartTotals } from './pricing';

export type CartAction =
  | {
      readonly type: 'add';
      readonly item: CartItem;
      readonly lineId: string;
      readonly quantity?: Quantity | undefined;
    }
  | { readonly type: 'quantity'; readonly lineId: string; readonly quantity: Quantity }
  | { readonly type: 'remove'; readonly lineId: string }
  | {
      readonly type: 'lineDiscount';
      readonly lineId: string;
      readonly discount: CartDiscount | null;
    }
  | { readonly type: 'billDiscount'; readonly discount: CartDiscount | null }
  | { readonly type: 'applyCode'; readonly code: AppliedCode }
  | { readonly type: 'removeCode'; readonly code: string }
  | { readonly type: 'customer'; readonly customer: CartCustomer | null }
  | { readonly type: 'note'; readonly note: string }
  | { readonly type: 'replace'; readonly cart: Cart }
  | { readonly type: 'clear' };

/** Pure: every change to the bill goes through here (ids are made by the caller). */
export function cartReducer(cart: Cart, action: CartAction): Cart {
  switch (action.type) {
    case 'add':
      return addItem(cart, action.item, action.lineId, action.quantity);
    case 'quantity':
      return setQuantity(cart, action.lineId, action.quantity);
    case 'remove':
      return removeLine(cart, action.lineId);
    case 'lineDiscount':
      return setLineDiscount(cart, action.lineId, action.discount);
    case 'billDiscount':
      return setBillDiscount(cart, action.discount);
    case 'applyCode':
      return applyCode(cart, action.code);
    case 'removeCode':
      return removeCode(cart, action.code);
    case 'customer':
      return setCustomer(cart, action.customer);
    case 'note':
      return setNote(cart, action.note);
    case 'replace':
      return action.cart;
    case 'clear':
      return emptyCart(cart.currency);
  }
}

export interface CartController {
  readonly cart: Cart;
  /** Null for an empty bill; otherwise the totals or the reason they cannot be computed. */
  readonly totals: Result<CartTotals, DomainError> | null;
  readonly add: (item: CartItem, quantity?: Quantity) => void;
  readonly dispatch: (action: CartAction) => void;
}

/** A bill in component state (the quick invoice); the POS keeps its bill in `PosCartProvider`. */
export function useCartController(
  currency = 'INR',
  customer: CartCustomer | null = null,
): CartController {
  const { ids } = useContainer();
  const [cart, dispatch] = useReducer(cartReducer, null, () => ({
    ...emptyCart(currency),
    customer,
  }));
  return {
    cart,
    totals: cart.lines.length === 0 ? null : priceCart(cart),
    add: (item, quantity) => {
      dispatch({ type: 'add', item, lineId: ids.next(), quantity });
    },
    dispatch,
  };
}

const PosCartContext = createContext<CartController | null>(null);

/**
 * The counter's bill lives above the business screens, so moving between the POS, payment, held
 * bills and the scanner never loses it.
 */
export function PosCartProvider({ children }: { readonly children: ReactNode }) {
  const controller = useCartController();
  return <PosCartContext value={controller}>{children}</PosCartContext>;
}

export function usePosCart(): CartController {
  const value = use(PosCartContext);
  if (value === null) throw new Error('usePosCart must be used inside <PosCartProvider>');
  return value;
}

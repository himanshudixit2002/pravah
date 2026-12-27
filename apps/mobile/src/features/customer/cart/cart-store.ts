import { z } from 'zod';
import { type KeyValueStorage, readJson, writeJson } from '@/lib/key-value-storage';
import { EMPTY_CART, MAX_LINE_QUANTITY, type CartState } from './cart';

/** AsyncStorage key of the cart (customer feature; cleared on sign-out by the customer layout). */
export const CART_STORAGE_KEY = 'pravah.customer.cart.v1';

const MoneySchema = z.object({ amount: z.string().regex(/^\d+$/), currency: z.string().length(3) });

const CartSchema = z.object({
  carts: z.array(
    z.object({
      organizationId: z.uuid(),
      businessSlug: z.string().min(1),
      businessName: z.string().min(1),
      orderingMode: z.enum(['enquiry', 'pay_at_store_or_delivery', 'pay_online']),
      lines: z.array(
        z.object({
          variantId: z.uuid(),
          productId: z.uuid(),
          productSlug: z.string().min(1),
          name: z.string().min(1),
          variantName: z.string().nullable(),
          imageUrl: z.string().nullable(),
          unitPrice: MoneySchema,
          quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
        }),
      ),
    }),
  ),
});

/**
 * The cart as an external store (`useSyncExternalStore`): one instance shared by the public
 * product pages and the customer cart screens, persisted so it survives restarts. A corrupt or
 * outdated snapshot is dropped rather than half-read.
 */
export class CartStore {
  private state: CartState = EMPTY_CART;
  private readonly listeners = new Set<() => void>();
  private loaded: Promise<void> | null = null;

  constructor(private readonly storage: KeyValueStorage) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    void this.load();
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): CartState => this.state;

  /** Reads the saved cart once; edits made before it finishes win over the saved copy. */
  load(): Promise<void> {
    this.loaded ??= readJson(this.storage, CART_STORAGE_KEY).then((saved) => {
      const parsed = CartSchema.safeParse(saved);
      if (parsed.success && this.state === EMPTY_CART) this.set(parsed.data, false);
    });
    return this.loaded;
  }

  update(change: (state: CartState) => CartState): void {
    this.set(change(this.state), true);
  }

  async clear(): Promise<void> {
    this.set(EMPTY_CART, false);
    await this.storage.removeItem(CART_STORAGE_KEY);
  }

  private set(next: CartState, persist: boolean): void {
    if (next === this.state) return;
    this.state = next;
    for (const listener of this.listeners) listener();
    if (persist) void writeJson(this.storage, CART_STORAGE_KEY, next);
  }
}

import { Quantity } from '@pravah/kernel';
import { InMemoryKeyValueStorage } from '@/lib/key-value-storage';
import { type Cart } from '../cart/cart';
import { priceCart } from '../cart/pricing';
import { aLine, cartWith, inr } from '../cart/test-fixtures';
import { BUSINESS_STORAGE_KEYS, clearBusinessStorage } from '../data/business-storage';
import {
  MAX_HELD_CARTS,
  heldCartScope,
  holdCart,
  listHeldCarts,
  removeHeldCart,
  type HeldCart,
} from './held-carts';

const cart: Cart = cartWith(
  [
    aLine('l1', { quantity: Quantity.of('1.25', 'kg'), unit: 'kg' }),
    aLine('l2', { variantId: 'v2', discount: { kind: 'flat', amount: inr('5') } }),
  ],
  {
    billDiscount: { kind: 'percent', basisPoints: 250 },
    codes: [
      {
        code: 'GOLD7XK2',
        kind: 'voucher',
        amount: inr('20'),
        treatment: 'promotional_expense',
        campaignName: null,
        reservationId: 'r-1',
      },
    ],
    customer: { id: 'c-1', name: 'Asha Verma', phone: '+919876543210' },
    note: 'Gift wrap',
  },
);

function held(id: string, heldAt = '2026-10-26T10:00:00.000Z'): HeldCart {
  return { id, label: `Bill ${id}`, heldAt, cart };
}

const scope = heldCartScope('org-1', 'branch-1');

describe('held carts', () => {
  it('resumes a parked bill exactly as it was parked', async () => {
    const storage = new InMemoryKeyValueStorage();
    await holdCart(storage, 'user-1', scope, held('h1'));

    const [resumed] = await listHeldCarts(storage, 'user-1', scope);

    expect(resumed?.cart).toEqual(cart);
    const before = priceCart(cart);
    const after = priceCart(resumed?.cart ?? cart);
    expect(after.ok && before.ok && after.value.grandTotal.equals(before.value.grandTotal)).toBe(
      true,
    );
  });

  it('lists newest first and keeps at most the limit', async () => {
    const storage = new InMemoryKeyValueStorage();
    for (let index = 0; index < MAX_HELD_CARTS + 2; index += 1) {
      await holdCart(storage, 'user-1', scope, held(`h${index}`));
    }

    const list = await listHeldCarts(storage, 'user-1', scope);

    expect(list).toHaveLength(MAX_HELD_CARTS);
    expect(list[0]?.id).toBe(`h${MAX_HELD_CARTS + 1}`);
  });

  it('keeps users and branches apart', async () => {
    const storage = new InMemoryKeyValueStorage();
    await holdCart(storage, 'user-1', scope, held('h1'));

    expect(await listHeldCarts(storage, 'user-2', scope)).toEqual([]);
    expect(await listHeldCarts(storage, 'user-1', heldCartScope('org-1', 'branch-2'))).toEqual([]);
  });

  it('removes a resumed bill and ignores entries that no longer parse', async () => {
    const storage = new InMemoryKeyValueStorage();
    await holdCart(storage, 'user-1', scope, held('h1'));
    await holdCart(storage, 'user-1', scope, held('h2'));
    await removeHeldCart(storage, 'user-1', scope, 'h1');

    expect((await listHeldCarts(storage, 'user-1', scope)).map((entry) => entry.id)).toEqual([
      'h2',
    ]);

    await storage.setItem(
      BUSINESS_STORAGE_KEYS.heldCarts,
      JSON.stringify({ 'user-1': { [scope]: [{ id: 'broken' }] } }),
    );
    expect(await listHeldCarts(storage, 'user-1', scope)).toEqual([]);
  });

  it('is wiped by the sign-out cleanup', async () => {
    const storage = new InMemoryKeyValueStorage();
    await holdCart(storage, 'user-1', scope, held('h1'));

    await clearBusinessStorage(storage);

    expect(storage.keys()).toEqual([]);
  });
});

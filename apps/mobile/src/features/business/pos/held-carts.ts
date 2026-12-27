import { Money, Quantity, UNIT_CODES } from '@pravah/kernel';
import { z } from 'zod';
import { type KeyValueStorage } from '@/lib/key-value-storage';
import { type Cart } from '../cart/cart';
import { BUSINESS_STORAGE_KEYS, readUserSlice, writeUserSlice } from '../data/business-storage';

/**
 * Bills parked at the counter (a customer steps away to fetch cash, the next one is served). Kept
 * on this device only, per user and per organization branch, newest first, at most
 * `MAX_HELD_CARTS`. Money and quantities are stored as integer strings, so a resumed bill is the
 * bill that was parked, to the paisa.
 */
export interface HeldCart {
  readonly id: string;
  readonly label: string;
  readonly heldAt: string;
  readonly cart: Cart;
}

export const MAX_HELD_CARTS = 20;

const IntegerString = z.string().regex(/^-?\d+$/);
const MoneySchema = z.object({ amount: IntegerString, currency: z.string().length(3) });
const QuantitySchema = z.object({ scaled: IntegerString, unit: z.enum(UNIT_CODES) });
const DiscountSchema = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('percent'), basisPoints: z.number().int().min(0).max(10_000) }),
    z.object({ kind: z.literal('flat'), amount: MoneySchema }),
  ])
  .nullable();

const StoredLineSchema = z.object({
  id: z.string().min(1),
  productId: z.string().nullable(),
  variantId: z.string().nullable(),
  name: z.string().min(1),
  sku: z.string().nullable(),
  hsnSac: z.string().nullable(),
  unit: z.enum(UNIT_CODES),
  unitPrice: MoneySchema,
  taxRateBasisPoints: z.number().int().min(0),
  cessBasisPoints: z.number().int().min(0),
  priceIncludesTax: z.boolean(),
  quantity: QuantitySchema,
  discount: DiscountSchema,
});

const StoredCodeSchema = z.object({
  code: z.string().min(1),
  kind: z.enum(['coupon', 'voucher']),
  amount: MoneySchema,
  treatment: z.enum(['discount_allowed', 'promotional_expense']),
  campaignName: z.string().nullable(),
  reservationId: z.string().nullable(),
});

const StoredCartSchema = z.object({
  currency: z.string().length(3),
  lines: z.array(StoredLineSchema),
  billDiscount: DiscountSchema,
  codes: z.array(StoredCodeSchema),
  customer: z
    .object({ id: z.string().min(1), name: z.string(), phone: z.string().nullable() })
    .nullable(),
  note: z.string(),
});

const StoredHeldCartSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  heldAt: z.string(),
  cart: StoredCartSchema,
});

type StoredCart = z.infer<typeof StoredCartSchema>;
type StoredDiscount = z.infer<typeof DiscountSchema>;

function discountFromStored(discount: StoredDiscount): Cart['billDiscount'] {
  if (discount === null) return null;
  return discount.kind === 'percent'
    ? { kind: 'percent', basisPoints: discount.basisPoints }
    : { kind: 'flat', amount: Money.fromJSON(discount.amount) };
}

function discountToStored(discount: Cart['billDiscount']): StoredDiscount {
  if (discount === null) return null;
  return discount.kind === 'percent'
    ? { kind: 'percent', basisPoints: discount.basisPoints }
    : { kind: 'flat', amount: discount.amount.toJSON() };
}

export function serializeCart(cart: Cart): StoredCart {
  return {
    currency: cart.currency,
    lines: cart.lines.map((line) => ({
      ...line,
      unitPrice: line.unitPrice.toJSON(),
      quantity: line.quantity.toJSON(),
      discount: discountToStored(line.discount),
    })),
    billDiscount: discountToStored(cart.billDiscount),
    codes: cart.codes.map((code) => ({ ...code, amount: code.amount.toJSON() })),
    customer: cart.customer,
    note: cart.note,
  };
}

export function deserializeCart(stored: StoredCart): Cart {
  return {
    currency: stored.currency,
    lines: stored.lines.map((line) => ({
      ...line,
      unitPrice: Money.fromJSON(line.unitPrice),
      quantity: Quantity.fromScaled(line.quantity.scaled, line.quantity.unit),
      discount: discountFromStored(line.discount),
    })),
    billDiscount: discountFromStored(stored.billDiscount),
    codes: stored.codes.map((code) => ({ ...code, amount: Money.fromJSON(code.amount) })),
    customer: stored.customer,
    note: stored.note,
  };
}

/** One list per organization branch: a bill parked at one counter never shows at another. */
export function heldCartScope(organizationId: string, branchId: string | null): string {
  return `${organizationId}:${branchId ?? 'none'}`;
}

/** The parked bills, newest first; entries that no longer parse are dropped, not shown half-read. */
export async function listHeldCarts(
  storage: KeyValueStorage,
  userId: string,
  scope: string,
): Promise<HeldCart[]> {
  const slice = await readUserSlice(storage, BUSINESS_STORAGE_KEYS.heldCarts, userId);
  const raw = slice[scope];
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const parsed = StoredHeldCartSchema.safeParse(entry);
    return parsed.success ? [{ ...parsed.data, cart: deserializeCart(parsed.data.cart) }] : [];
  });
}

async function writeList(
  storage: KeyValueStorage,
  userId: string,
  scope: string,
  carts: readonly HeldCart[],
): Promise<void> {
  const slice = await readUserSlice(storage, BUSINESS_STORAGE_KEYS.heldCarts, userId);
  await writeUserSlice(storage, BUSINESS_STORAGE_KEYS.heldCarts, userId, {
    ...slice,
    [scope]: carts.map((held) => ({ ...held, cart: serializeCart(held.cart) })),
  });
}

/** Parks a bill at the top of the list; the oldest falls off past the limit. */
export async function holdCart(
  storage: KeyValueStorage,
  userId: string,
  scope: string,
  held: HeldCart,
): Promise<void> {
  const current = await listHeldCarts(storage, userId, scope);
  const next = [held, ...current.filter((entry) => entry.id !== held.id)].slice(0, MAX_HELD_CARTS);
  await writeList(storage, userId, scope, next);
}

export async function removeHeldCart(
  storage: KeyValueStorage,
  userId: string,
  scope: string,
  id: string,
): Promise<void> {
  const current = await listHeldCarts(storage, userId, scope);
  await writeList(
    storage,
    userId,
    scope,
    current.filter((entry) => entry.id !== id),
  );
}

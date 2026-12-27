import { Money, Quantity, asId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type CartFacts, type RewardsRedemptionPort } from '../../domain/ports';

export interface RewardsRedemptionFixture {
  readonly port: RewardsRedemptionPort;
  /** A code the port accepts for `cart` (registered by the fixture). */
  readonly validCode: string;
  readonly cart: CartFacts;
}

export const CONTRACT_CART: CartFacts = {
  organizationId: asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  branchId: null,
  customerId: null,
  cartTotal: Money.of(100_000, 'INR'),
  lines: [{ productId: null, variantId: null, categoryId: null, quantity: Quantity.of(1), net: Money.of(100_000, 'INR') }],
};

/**
 * Any `RewardsRedemptionPort` (rewards' `SalesRedemptionAdapter` must pass it): unknown codes are
 * refused with a reason, a valid code quotes at most the cart, is reserved once per invoice and can
 * be released.
 */
export function rewardsRedemptionContract(factory: () => RewardsRedemptionFixture | Promise<RewardsRedemptionFixture>): void {
  it('refuses unknown codes with a reason instead of failing', async () => {
    const { port, cart } = await factory();
    const checked = await port.validateCode('NO-SUCH-CODE', cart);
    expect(checked).toEqual({ ok: true, value: { valid: false, reason: 'CODE_NOT_FOUND' } });
  });

  it('quotes a valid code within the cart, reserves it for one invoice and releases it', async () => {
    const { port, validCode, cart } = await factory();
    const checked = await port.validateCode(validCode, cart);
    if (!checked.ok || !checked.value.valid) throw new Error('the fixture code must be valid');
    const quote = checked.value.quote;
    expect(quote.amount.isPositive()).toBe(true);
    expect(quote.amount.lessThanOrEqual(cart.cartTotal)).toBe(true);
    const context = { organizationId: cart.organizationId, invoiceId: 'bbbbbbbb-0000-4000-8000-000000000001', customerId: null, idempotencyKey: 'contract-1' };
    const applied = await port.applyRedemption(quote, context);
    expect(applied.ok && applied.value.code).toBe(quote.code);
    const again = await port.applyRedemption(quote, context);
    expect(again.ok).toBe(true);
    const other = await port.applyRedemption(quote, { ...context, invoiceId: 'bbbbbbbb-0000-4000-8000-000000000002', idempotencyKey: 'contract-2' });
    expect(other.ok).toBe(false);
    if (!applied.ok) return;
    expect((await port.release(applied.value, { organizationId: cart.organizationId, invoiceId: context.invoiceId, reason: 'test' })).ok).toBe(true);
  });
}

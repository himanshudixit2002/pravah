import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { ProductSnapshot, type ProductSnapshotProps } from './product-snapshot';
import { aProduct } from './testing/fixtures';

function props(): ProductSnapshotProps {
  const product = aProduct();
  const variant = product.defaultVariant;
  if (variant === null) throw new Error('setup');
  const snapshot = product.snapshotFor(variant.id, 'Food > Tea');
  if (!snapshot.ok) throw new Error('setup');
  return {
    ...snapshot.value.props,
    wholesaleTiers: [{ minQuantity: 5, price: Money.of(9000, 'INR') }],
  };
}

describe('ProductSnapshot', () => {
  it('is deeply frozen', () => {
    const snapshot = ProductSnapshot.of(props());
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.props)).toBe(true);
    expect(Object.isFrozen(snapshot.props.wholesaleTiers)).toBe(true);
    expect(Object.isFrozen(snapshot.props.wholesaleTiers[0])).toBe(true);
    expect(() => {
      (snapshot.props as { name: string }).name = 'changed';
    }).toThrow();
    expect(snapshot.props.name).toBe('Masala Chai');
  });

  it('does not share the tier array with the caller', () => {
    const tiers = [{ minQuantity: 5, price: Money.of(9000, 'INR') }];
    const snapshot = ProductSnapshot.of({ ...props(), wholesaleTiers: tiers });
    tiers[0] = { minQuantity: 99, price: Money.of(1, 'INR') };
    expect(snapshot.props.wholesaleTiers[0]?.minQuantity).toBe(5);
  });

  it('exposes display name, ids, equality and JSON with money as minor units', () => {
    const snapshot = ProductSnapshot.of(props());
    expect(snapshot.displayName).toBe('Masala Chai');
    expect(ProductSnapshot.of({ ...props(), variantName: 'M / Red' }).displayName).toBe(
      'Masala Chai (M / Red)',
    );
    expect(snapshot.productId).toBe(props().productId);
    expect(snapshot.variantId).toBe(props().variantId);
    expect(snapshot.equals(ProductSnapshot.of(props()))).toBe(true);
    expect(snapshot.equals(ProductSnapshot.of({ ...props(), categoryPath: null }))).toBe(false);
    expect(snapshot.toJSON()).toMatchObject({
      name: 'Masala Chai',
      sku: 'CHAI-250',
      hsnSac: '0902',
      unit: 'pcs',
      taxRateBasisPoints: 500,
      sellingPrice: { amount: '10000', currency: 'INR' },
      mrp: { amount: '12000', currency: 'INR' },
      costPrice: { amount: '6000', currency: 'INR' },
      wholesaleTiers: [{ minQuantity: 5, price: { amount: '9000', currency: 'INR' } }],
      categoryPath: 'Food > Tea',
    });
  });
});

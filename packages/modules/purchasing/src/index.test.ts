import { describe, expect, it } from 'vitest';
import {
  MODULE_NAME,
  PurchasingErrors,
  createInMemoryPurchasing,
  createPurchasingModule,
  createPurchasingTestKit,
} from './index';

describe('purchasing module', () => {
  it('exposes its name, errors and the factories', async () => {
    expect(MODULE_NAME).toBe('purchasing');
    expect(PurchasingErrors.Overpayment.code).toBe('PURCHASING_OVERPAYMENT');
    const plain = createInMemoryPurchasing();
    expect(Object.keys(plain.module.useCases)).toHaveLength(18);
    expect(Object.keys(plain.module.queries)).toHaveLength(15);
    expect(Object.keys(plain.module.jobs)).toHaveLength(2);
    expect(plain.module.handlers).toHaveLength(0);
    expect(Object.keys(createPurchasingModule(plain.deps).useCases)).toHaveLength(18);
    const kit = createPurchasingTestKit();
    const vendor = await kit.seedVendor();
    expect(vendor.name).toBe('Sharma Traders');
    expect(kit.seedProduct().type).toBe('product');
  });
});

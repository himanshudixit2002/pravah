import { describe, expect, it } from 'vitest';
import * as inventory from './index';

describe('@pravah/inventory public API', () => {
  it('exposes its name, factories, use cases and handlers', () => {
    expect(inventory.MODULE_NAME).toBe('inventory');
    const kit = inventory.createInventoryTestKit();
    expect(Object.keys(kit.module.useCases)).toHaveLength(13);
    expect(Object.keys(kit.module.queries)).toHaveLength(10);
    expect(kit.module.handlers.map((h) => h.name)).toEqual([
      'inventory.onGoodsReceived',
      'inventory.onInvoiceIssued',
      'inventory.onInvoiceVoided',
      'inventory.onCreditNoteIssued',
      'inventory.onOrderPlaced',
      'inventory.onOrderStatusChanged',
      'inventory.onPrizeFulfilled',
    ]);
  });
});

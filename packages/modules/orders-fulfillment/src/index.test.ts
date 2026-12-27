import { describe, expect, it } from 'vitest';
import {
  MODULE_NAME,
  OrderErrors,
  createInMemoryOrdersFulfillment,
  createOrdersTestKit,
  orderStatusMachine,
} from './index';

describe('orders-fulfillment module', () => {
  it('exposes its name, the state machine and both factories', async () => {
    expect(MODULE_NAME).toBe('orders-fulfillment');
    expect(OrderErrors.SlotFull.code).toBe('ORDER_SLOT_FULL');
    expect(orderStatusMachine.canMove('placed', 'confirmed')).toBe(true);
    const plain = createInMemoryOrdersFulfillment();
    expect(Object.keys(plain.useCases)).toHaveLength(15);
    expect(Object.keys(plain.queries)).toHaveLength(10);
    expect(Object.keys(plain.jobs)).toEqual(['cancelStaleUnpaidOrders']);
    expect(plain.handlers.map((h) => h.event).sort()).toEqual([
      'CustomerMerged',
      'InvoiceIssued',
      'OrderStatusChanged',
      'PaymentCaptured',
      'PaymentFailed',
      'PaymentRefunded',
    ]);
    const kit = createOrdersTestKit();
    const placed = await kit.module.useCases.placeOrder.execute(kit.checkout(), kit.shopper());
    expect(placed.ok && placed.value.order.number).toBe('ORD/2026-27/0001');
  });
});

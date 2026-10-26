import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  PurchaseOrderActionInputSchema,
  type PurchaseOrderActionInput,
  type PurchaseOrderDto,
} from '../contracts/purchase-orders';
import { closePurchaseOrder } from '../domain/purchase-order';
import { type PurchasingDeps } from './deps';
import { transitionPurchaseOrder } from './transition-purchase-order';
import { parseInput } from './validate';

/** Closes a received order, or short-closes a partly received one when the rest will not come. */
export class ClosePurchaseOrderUseCase {
  constructor(private readonly deps: Pick<PurchasingDeps, 'purchaseOrders'>) {}

  async execute(input: PurchaseOrderActionInput, ctx: ActorContext): AsyncResult<PurchaseOrderDto> {
    const parsed = parseInput(PurchaseOrderActionInputSchema, input);
    if (!parsed.ok) return parsed;
    return transitionPurchaseOrder(this.deps, ctx, parsed.value, (order, now) =>
      closePurchaseOrder(order, now),
    );
  }
}

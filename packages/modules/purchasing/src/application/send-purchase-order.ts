import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  PurchaseOrderActionInputSchema,
  type PurchaseOrderActionInput,
  type PurchaseOrderDto,
} from '../contracts/purchase-orders';
import { sendPurchaseOrder } from '../domain/purchase-order';
import { type PurchasingDeps } from './deps';
import { transitionPurchaseOrder } from './transition-purchase-order';
import { parseInput } from './validate';

/** draft → sent: the order is final and goods can be received against it. */
export class SendPurchaseOrderUseCase {
  constructor(private readonly deps: Pick<PurchasingDeps, 'purchaseOrders'>) {}

  async execute(input: PurchaseOrderActionInput, ctx: ActorContext): AsyncResult<PurchaseOrderDto> {
    const parsed = parseInput(PurchaseOrderActionInputSchema, input);
    if (!parsed.ok) return parsed;
    return transitionPurchaseOrder(this.deps, ctx, parsed.value, (order, now) =>
      sendPurchaseOrder(order, now),
    );
  }
}

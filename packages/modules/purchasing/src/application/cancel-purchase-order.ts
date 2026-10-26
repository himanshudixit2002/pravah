import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  CancelPurchaseOrderInputSchema,
  type CancelPurchaseOrderInput,
  type PurchaseOrderDto,
} from '../contracts/purchase-orders';
import { cancelPurchaseOrder } from '../domain/purchase-order';
import { type PurchasingDeps } from './deps';
import { transitionPurchaseOrder } from './transition-purchase-order';
import { parseInput } from './validate';

/** Cancels a draft or sent order nothing was received against (otherwise close it). */
export class CancelPurchaseOrderUseCase {
  constructor(private readonly deps: Pick<PurchasingDeps, 'purchaseOrders'>) {}

  async execute(input: CancelPurchaseOrderInput, ctx: ActorContext): AsyncResult<PurchaseOrderDto> {
    const parsed = parseInput(CancelPurchaseOrderInputSchema, input);
    if (!parsed.ok) return parsed;
    return transitionPurchaseOrder(this.deps, ctx, parsed.value, (order, now) =>
      cancelPurchaseOrder(order, parsed.value.reason ?? '', now),
    );
  }
}

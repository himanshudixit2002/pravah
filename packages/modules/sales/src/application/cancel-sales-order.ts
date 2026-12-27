import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { salesOrderMachine } from '../domain/sales-order';
import { type SalesOrderDto } from '../contracts/dtos';
import { CancelSalesOrderInputSchema, type CancelSalesOrderInput } from '../contracts/document-inputs';
import { PERMISSIONS, checkVersion, requireMember } from './access';
import { type SalesDeps } from './deps';
import { loadSalesOrder } from './document-support';
import { toSalesOrderDto } from './dto';
import { parseInput, writeMeta } from './support';

/** Cancels a draft or confirmed sales order with a reason. */
export class CancelSalesOrderUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'salesOrders'>) {}

  async execute(input: CancelSalesOrderInput, ctx: ActorContext): AsyncResult<SalesOrderDto> {
    const orgId = requireMember(ctx, PERMISSIONS.quotation);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CancelSalesOrderInputSchema, input);
    if (!parsed.ok) return parsed;
    const order = await loadSalesOrder(this.deps, ctx, orgId.value, parsed.value.salesOrderId);
    if (!order.ok) return order;
    const version = checkVersion(order.value.version, parsed.value.expectedVersion, 'sales order');
    if (!version.ok) return version;
    const allowed = salesOrderMachine.transition(order.value.status, 'cancel');
    if (!allowed.ok) return allowed;
    const moved = await this.deps.salesOrders.transition(
      orgId.value,
      order.value.id,
      { event: 'cancel', reason: parsed.value.reason },
      parsed.value.expectedVersion,
      writeMeta(ctx),
    );
    return moved.ok ? ok(toSalesOrderDto(moved.value)) : moved;
  }
}

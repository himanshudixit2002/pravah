import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { SalesOrder } from '../domain/sales-order';
import { type SalesOrderDto } from '../contracts/dtos';
import { CreateSalesOrderInputSchema, type CreateSalesOrderInput } from '../contracts/document-inputs';
import { PERMISSIONS, requireBranch, requireMember } from './access';
import { type SalesDeps } from './deps';
import { buildContent } from './document-builder';
import { toSalesOrderDto } from './dto';
import { parseInput, writeMeta } from './support';

type Deps = Pick<SalesDeps, 'salesOrders' | 'settings' | 'customers' | 'catalog' | 'ids' | 'tax'>;

/** A draft sales order (without a quotation); `ConfirmSalesOrder` numbers it. */
export class CreateSalesOrderUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: CreateSalesOrderInput, ctx: ActorContext): AsyncResult<SalesOrderDto> {
    const orgId = requireMember(ctx, PERMISSIONS.quotation);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateSalesOrderInputSchema, input);
    if (!parsed.ok) return parsed;
    const branch = requireBranch(ctx, parsed.value.branchId ?? null);
    if (!branch.ok) return branch;
    const built = await buildContent(this.deps, orgId.value, parsed.value);
    if (!built.ok) return built;
    const order = SalesOrder.create({
      ...built.value.content,
      id: asId<'SalesOrderId'>(parsed.value.id ?? this.deps.ids.next()),
      organizationId: orgId.value,
      currency: built.value.settings.currency,
      quotationId: null,
      now: ctx.clock.now(),
      actorId: ctx.actorId,
    });
    if (!order.ok) return order;
    const saved = await this.deps.salesOrders.saveDraft(order.value, null, writeMeta(ctx));
    return saved.ok ? ok(toSalesOrderDto(saved.value)) : saved;
  }
}

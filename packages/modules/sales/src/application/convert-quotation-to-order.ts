import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { SalesErrors } from '../domain/errors';
import { SalesOrder } from '../domain/sales-order';
import { type SalesOrderDto } from '../contracts/dtos';
import { QuotationActionInputSchema, type QuotationActionInput } from '../contracts/document-inputs';
import { PERMISSIONS, checkVersion, requireMember } from './access';
import { type SalesDeps } from './deps';
import { loadQuotation, loadSalesOrder } from './document-support';
import { toSalesOrderDto } from './dto';
import { parseInput, writeMeta } from './support';

/**
 * Turns an accepted quotation into a draft sales order with the same lines and totals, then marks
 * the quotation converted. Repeating it returns the sales order made the first time.
 */
export class ConvertQuotationToOrderUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'quotations' | 'salesOrders' | 'ids'>) {}

  async execute(input: QuotationActionInput, ctx: ActorContext): AsyncResult<SalesOrderDto> {
    const orgId = requireMember(ctx, PERMISSIONS.quotation);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(QuotationActionInputSchema, input);
    if (!parsed.ok) return parsed;
    const quotation = await loadQuotation(this.deps, ctx, orgId.value, parsed.value.quotationId);
    if (!quotation.ok) return quotation;
    const q = quotation.value.snapshot();
    if (q.status === 'converted' && q.convertedTo?.type === 'sales_order') {
      const existing = await loadSalesOrder(this.deps, ctx, orgId.value, q.convertedTo.id);
      return existing.ok ? ok(toSalesOrderDto(existing.value)) : existing;
    }
    if (q.status !== 'accepted') return err(SalesErrors.AlreadyConverted({ status: q.status }));
    const version = checkVersion(q.version, parsed.value.expectedVersion, 'quotation');
    if (!version.ok) return version;
    const order = SalesOrder.create({
      ...q,
      id: asId<'SalesOrderId'>(this.deps.ids.next()),
      quotationId: q.id,
      now: ctx.clock.now(),
      actorId: ctx.actorId,
    });
    if (!order.ok) return order;
    const meta = writeMeta(ctx);
    const saved = await this.deps.salesOrders.saveDraft(order.value, null, meta);
    if (!saved.ok) return saved;
    const marked = await this.deps.quotations.transition(
      orgId.value,
      q.id,
      { event: 'convert', convertedType: 'sales_order', convertedId: saved.value.id },
      q.version,
      meta,
    );
    return marked.ok ? ok(toSalesOrderDto(saved.value)) : marked;
  }
}

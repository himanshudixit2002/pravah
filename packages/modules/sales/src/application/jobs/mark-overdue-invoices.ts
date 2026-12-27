import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { JobInputSchema, type JobInput } from '../../contracts/document-inputs';
import { requireSystem } from '../access';
import { type SalesDeps } from '../deps';
import { parseInput, workerMeta } from '../support';

/** `sales_mark_overdue`: collectible invoices past their due date become overdue. */
export class MarkOverdueInvoicesJob {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices' | 'clock'>) {}

  async execute(input: JobInput, ctx: ActorContext): AsyncResult<{ marked: number }> {
    const allowed = requireSystem(ctx);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(JobInputSchema, input);
    if (!parsed.ok) return parsed;
    const asOf = parsed.value.asOf ? new Date(parsed.value.asOf) : this.deps.clock.now();
    const marked = await this.deps.invoices.markOverdue(asOf, workerMeta(this.deps.clock, ctx.correlationId));
    return marked.ok ? ok({ marked: marked.value }) : marked;
  }
}

import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { ListBillingInvoicesInputSchema, type ListBillingInvoicesInput } from '../contracts/inputs';
import { toBillingInvoiceDto } from '../contracts/mappers';
import { type BillingInvoiceDto } from '../contracts/schemas';
import { type BillingInvoiceRepository } from '../domain/ports';
import { requireBillingManager, resolveOrganization } from './authorization';
import { parseInput } from './deps';

/** Platform invoices of the organization, newest first, for the billing page. */
export class ListBillingInvoicesQuery {
  constructor(private readonly invoices: BillingInvoiceRepository) {}

  async execute(
    input: ListBillingInvoicesInput,
    ctx: ActorContext,
  ): AsyncResult<BillingInvoiceDto[]> {
    const parsed = parseInput(ListBillingInvoicesInputSchema, input);
    if (!parsed.ok) return parsed;
    const org = resolveOrganization(ctx, null);
    if (!org.ok) return org;
    const allowed = requireBillingManager(ctx);
    if (!allowed.ok) return allowed;
    const invoices = await this.invoices.listByOrganization(org.value, parsed.value.limit);
    if (!invoices.ok) return invoices;
    return ok(invoices.value.map(toBillingInvoiceDto));
  }
}

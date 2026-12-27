import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type PaymentLinkDto } from '../../contracts/dtos';
import { ListPaymentLinksInputSchema } from '../../contracts/inputs';
import { requirePaymentViewer } from '../access';
import { parseInput, type PaymentsDeps } from '../deps';
import { toLinkDto } from '../dto';

/** Every payment link of one invoice, newest first (the invoice screen shows the active one). */
export class ListPaymentLinksQuery {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<readonly PaymentLinkDto[]> {
    const input = parseInput(ListPaymentLinksInputSchema, raw);
    if (!input.ok) return input;
    const organizationId = asId<'OrganizationId'>(input.value.organizationId);
    const allowed = requirePaymentViewer(ctx, organizationId);
    if (!allowed.ok) return allowed;
    const links = await this.deps.links.listByInvoice(organizationId, asId(input.value.invoiceId));
    return links.ok ? ok(links.value.map(toLinkDto)) : links;
  }
}

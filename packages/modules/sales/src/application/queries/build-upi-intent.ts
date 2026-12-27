import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { SalesErrors } from '../../domain/errors';
import { buildUpiIntent } from '../../domain/upi';
import { type UpiIntentDto } from '../../contracts/dtos';
import { BuildUpiIntentInputSchema, type BuildUpiIntentInput } from '../../contracts/invoice-inputs';
import { PERMISSIONS, requireMember } from '../access';
import { type SalesDeps } from '../deps';
import { moneyDto } from '../dto';
import { loadInvoice } from '../invoice-support';
import { parseInput } from '../support';

/**
 * The `upi://pay?...` intent for what is still due on an invoice (printed as a UPI QR or opened
 * on a phone). Payment links through the gateway are the payments module's job.
 */
export class BuildUpiIntentQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices'>) {}

  async execute(input: BuildUpiIntentInput, ctx: ActorContext): AsyncResult<UpiIntentDto> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(BuildUpiIntentInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    const p = invoice.value.snapshot();
    if (!invoice.value.isCollectible() || p.number === null) {
      return err(SalesErrors.NothingOutstanding({ status: p.status }));
    }
    const amount = invoice.value.outstanding();
    const uri = buildUpiIntent({
      payeeVpa: parsed.value.payeeVpa,
      payeeName: parsed.value.payeeName,
      amount,
      note: `Invoice ${p.number}`,
      reference: p.number,
      merchantCode: parsed.value.merchantCode,
    });
    return uri.ok ? ok({ uri: uri.value, amount: moneyDto(amount), reference: p.number }) : uri;
  }
}

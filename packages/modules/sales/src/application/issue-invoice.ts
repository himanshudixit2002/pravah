import { ensureRemaining, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { SalesErrors } from '../domain/errors';
import { type InvoiceDto } from '../contracts/dtos';
import { IssueInvoiceInputSchema, type IssueInvoiceInput } from '../contracts/invoice-inputs';
import { PERMISSIONS, requireMember } from './access';
import { type SalesDeps } from './deps';
import { toInvoiceDto } from './dto';
import { buildQr, loadInvoice } from './invoice-support';
import { parseInput, writeMeta } from './support';

type Deps = Pick<SalesDeps, 'invoices' | 'entitlements' | 'qrSigner' | 'publicBaseUrl'>;

/**
 * Issues a draft: plan limit (`invoices_per_month`), then one unit of work (`sales_issue_invoice`)
 * assigns the gapless number, fingerprint and due date, issues tracked stock through inventory and
 * publishes `InvoiceIssued`. Retrying with the same idempotency key returns the same invoice. The
 * signed QR code is cached on the invoice afterwards (it is deterministic, so a retry re-attaches).
 */
export class IssueInvoiceUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: IssueInvoiceInput, ctx: ActorContext): AsyncResult<InvoiceDto> {
    const orgId = requireMember(ctx, PERMISSIONS.issue);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(IssueInvoiceInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    if (invoice.value.status === 'draft') {
      if (invoice.value.snapshot().isProforma) return err(SalesErrors.ProformaNotIssuable());
      // A replay of an already issued invoice must not be refused by a limit reached since.
      const remaining = await ensureRemaining(this.deps.entitlements, orgId.value, 'invoices_per_month');
      if (!remaining.ok) return remaining;
    }
    const issued = await this.deps.invoices.issue(
      { organizationId: orgId.value, invoiceId: invoice.value.id, idempotencyKey: parsed.value.idempotencyKey },
      writeMeta(ctx),
    );
    if (!issued.ok) return issued;
    const qr = await buildQr(this.deps, issued.value.invoice);
    if (!qr.ok) return qr;
    if (issued.value.invoice.snapshot().qrSignature !== qr.value.signature) {
      const attached = await this.deps.invoices.attachQrSignature(orgId.value, invoice.value.id, qr.value.signature);
      if (!attached.ok) return attached;
      issued.value.invoice.attachQrSignature(qr.value.signature);
    }
    return ok(toInvoiceDto(issued.value.invoice));
  }
}

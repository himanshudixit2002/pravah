import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { SalesErrors } from '../../domain/errors';
import { type InvoiceQrViewDto, type QrPayloadDto } from '../../contracts/dtos';
import {
  InvoiceIdInputSchema,
  QrCodeInputSchema,
  type InvoiceIdInput,
  type QrCodeInput,
} from '../../contracts/invoice-inputs';
import { PERMISSIONS, requireMember } from '../access';
import { type SalesDeps } from '../deps';
import { moneyDto, quantityDto } from '../dto';
import { buildQr, loadInvoice, verifyQr } from '../invoice-support';
import { parseInput } from '../support';

/** The signed QR code (token and link) printed on an issued invoice. */
export class BuildQrPayloadQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices' | 'qrSigner' | 'publicBaseUrl'>) {}

  async execute(input: InvoiceIdInput, ctx: ActorContext): AsyncResult<QrPayloadDto> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(InvoiceIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    return buildQr(this.deps, invoice.value);
  }
}

export interface VerifiedQr {
  readonly organizationId: string;
  readonly invoiceId: string;
  readonly grandTotal: { amount: string; currency: string };
  readonly issueDate: string;
}

/**
 * Checks a scanned code's HMAC (no database read): proves the code was made by this platform for
 * these facts. Anyone may call it; rewards uses it before accepting a QR claim.
 */
export class VerifyQrPayloadQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'qrSigner'>) {}

  async execute(input: QrCodeInput, _ctx: ActorContext): AsyncResult<VerifiedQr> {
    const parsed = parseInput(QrCodeInputSchema, input);
    if (!parsed.ok) return parsed;
    const verified = await verifyQr(this.deps.qrSigner, parsed.value.code);
    if (!verified.ok) return verified;
    const c = verified.value.claims;
    return ok({
      organizationId: c.organizationId,
      invoiceId: c.invoiceId,
      grandTotal: { amount: c.grandTotalMinor.toString(), currency: 'INR' },
      issueDate: c.issueDate,
    });
  }
}

/**
 * What anyone holding the paper invoice sees after scanning: the code is verified, then the
 * invoice is read server-side and must still match (same total and date, not void). Contact
 * details are never returned; linking the scanner to the customer goes through customers'
 * `LinkByInvoiceQr`, which verifies the recorded contact first.
 */
export class GetInvoiceByQrQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'qrSigner' | 'invoiceLookup'>) {}

  async execute(input: QrCodeInput, _ctx: ActorContext): AsyncResult<InvoiceQrViewDto> {
    const parsed = parseInput(QrCodeInputSchema, input);
    if (!parsed.ok) return parsed;
    const verified = await verifyQr(this.deps.qrSigner, parsed.value.code);
    if (!verified.ok) return verified;
    const c = verified.value.claims;
    const facts = await this.deps.invoiceLookup.findById(asId<'OrganizationId'>(c.organizationId), c.invoiceId);
    if (!facts.ok) return facts;
    const f = facts.value;
    if (
      f === null ||
      f.status === 'void' ||
      f.number === null ||
      f.issueDate !== c.issueDate ||
      f.grandTotal.amount !== c.grandTotalMinor
    ) {
      return err(SalesErrors.QrMismatch({ invoiceId: c.invoiceId }));
    }
    return ok({
      organizationId: f.organizationId,
      invoiceId: f.invoiceId,
      number: f.number,
      status: f.status,
      issueDate: f.issueDate,
      grandTotal: moneyDto(f.grandTotal),
      outstanding: moneyDto(f.outstanding),
      customerId: f.customerId,
      lines: f.lines.map((l) => ({ description: l.description, quantity: quantityDto(l.quantity), total: moneyDto(l.total) })),
    });
  }
}

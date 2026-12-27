import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { SalesErrors } from '../domain/errors';
import { ShareInvoiceInputSchema, type ShareInvoiceInput } from '../contracts/invoice-inputs';
import { PERMISSIONS, requireMember } from './access';
import { type SalesDeps } from './deps';
import { buildQr, loadInvoice } from './invoice-support';
import { parseInput } from './support';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164 = /^\+[1-9]\d{6,14}$/;

/**
 * Sends the invoice link (the signed QR link: it opens the invoice and the claim page) by email,
 * SMS or WhatsApp through the messaging adapters behind `DocumentShareSender`.
 */
export class ShareInvoiceUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices' | 'share' | 'qrSigner' | 'publicBaseUrl'>) {}

  async execute(input: ShareInvoiceInput, ctx: ActorContext): AsyncResult<{ messageId: string; link: string }> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ShareInvoiceInputSchema, input);
    if (!parsed.ok) return parsed;
    const { channel, to } = parsed.value;
    const validTo = channel === 'email' ? EMAIL.test(to) : E164.test(to);
    if (!validTo) return err(SalesErrors.ShareRecipientRequired({ channel }));
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    if (invoice.value.status === 'void') return err(SalesErrors.InvoiceNotOpen({ status: 'void' }));
    const qr = await buildQr(this.deps, invoice.value);
    if (!qr.ok) return qr;
    const p = invoice.value.snapshot();
    const number = p.number ?? '';
    const amount = p.totals.grandTotal.format();
    const body =
      parsed.value.message ??
      `Invoice ${number} for ${amount}. View, pay or claim your rewards: ${qr.value.link}`;
    const sent = await this.deps.share.send({
      organizationId: orgId.value,
      channel,
      to,
      subject: `Invoice ${number}`,
      body,
      link: qr.value.link,
      documentType: 'invoice',
      documentId: p.id,
    });
    return sent.ok ? ok({ messageId: sent.value.messageId, link: qr.value.link }) : sent;
  }
}

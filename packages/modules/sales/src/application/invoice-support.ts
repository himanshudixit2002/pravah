import {
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { SalesErrors } from '../domain/errors';
import { type Invoice } from '../domain/invoice';
import { type InvoiceRepository, type QrSigner } from '../domain/ports';
import {
  canonicalQrMessage,
  decodeQrToken,
  encodeQrToken,
  qrLink,
  type QrClaims,
  type QrToken,
} from '../domain/qr-payload';
import { type QrPayloadDto } from '../contracts/dtos';
import { requireBranch } from './access';

/** Loads an invoice of the context's organization that the member's branch scope covers. */
export async function loadInvoice(
  invoices: Pick<InvoiceRepository, 'findById'>,
  ctx: ActorContext,
  organizationId: OrganizationId,
  invoiceId: string,
): AsyncResult<Invoice> {
  const found = await invoices.findById(organizationId, asId<'InvoiceId'>(invoiceId));
  if (!found.ok) return found;
  if (found.value === null) return err(SalesErrors.InvoiceNotFound({ invoiceId }));
  const branch = requireBranch(ctx, found.value.snapshot().branchId);
  return branch.ok ? ok(found.value) : branch;
}

/** The facts an issued invoice's QR code vouches for. */
export function qrClaimsOf(invoice: Invoice): Result<QrClaims, DomainError> {
  const p = invoice.snapshot();
  if (p.issueDate === null || p.number === null || p.isProforma || p.status === 'draft') {
    return err(SalesErrors.InvoiceNotOpen({ status: p.status, reason: 'only issued invoices carry a QR code' }));
  }
  return ok({
    organizationId: p.organizationId,
    invoiceId: p.id,
    grandTotalMinor: p.totals.grandTotal.amount,
    issueDate: p.issueDate,
  });
}

/** Signs the invoice's claims (deterministic HMAC, so re-signing gives the same code). */
export async function buildQr(
  deps: { qrSigner: QrSigner; publicBaseUrl: string },
  invoice: Invoice,
): AsyncResult<QrPayloadDto> {
  const claims = qrClaimsOf(invoice);
  if (!claims.ok) return claims;
  const signature = await deps.qrSigner.sign(canonicalQrMessage(claims.value));
  const token = encodeQrToken({ claims: claims.value, signature });
  return ok({ token, link: qrLink(deps.publicBaseUrl, token), signature });
}

/** Parses and authenticates a scanned code; any tampering fails the HMAC check. */
export async function verifyQr(signer: QrSigner, code: string): AsyncResult<QrToken> {
  const decoded = decodeQrToken(code);
  if (!decoded.ok) return decoded;
  const valid = await signer.verify(canonicalQrMessage(decoded.value.claims), decoded.value.signature);
  return valid ? decoded : err(SalesErrors.QrInvalid({ reason: 'signature' }));
}

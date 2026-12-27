import { asId, err, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { RewardsErrors } from '../../domain/errors';
import { localDate } from '../../domain/time';
import { SubmitClaimByQrInputSchema, type ClaimSubmissionDto, type SubmitClaimByQrInput } from '../../contracts/claims';
import { type RewardsDeps } from '../deps';
import { parseInput } from '../validate';
import { claimantOf, intakeClaim, type IntakeDeps } from './claim-intake';

/**
 * Route 1: the customer scans the signed QR on a platform invoice. Instant verification (sales checks
 * the HMAC), the invoice must be live and not belong to someone else, then immediate reward evaluation
 * when the claim is low-risk. No CAPTCHA: the signature is the proof.
 */
export class SubmitClaimByQrUseCase {
  constructor(private readonly deps: IntakeDeps & Pick<RewardsDeps, 'invoiceQr' | 'invoices'>) {}

  async execute(input: SubmitClaimByQrInput, ctx: ActorContext): AsyncResult<ClaimSubmissionDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(SubmitClaimByQrInputSchema, input);
    if (!parsed.ok) return parsed;
    const verified = await this.deps.invoiceQr.verify(parsed.value.qrPayload);
    if (!verified.ok) return verified;
    if (verified.value === null) return err(RewardsErrors.ClaimQrInvalid());
    const org = verified.value.organizationId;
    const snapshot = await this.deps.invoices.byId(org, verified.value.invoiceId);
    if (!snapshot.ok) return snapshot;
    const invoice = snapshot.value;
    if (invoice === null) return err(RewardsErrors.ClaimInvoiceNotFound({ invoiceId: verified.value.invoiceId }));
    if (invoice.voided) return err(RewardsErrors.ClaimInvoiceVoid({ invoiceId: invoice.id }));
    const customerId = await claimantOf(this.deps, org, actor.value);
    if (!customerId.ok) return customerId;
    if (invoice.customerId !== null && invoice.customerId !== customerId.value) {
      return err(RewardsErrors.ClaimInvoiceMismatch({ reason: 'the invoice belongs to another customer' }));
    }
    return intakeClaim(
      this.deps,
      {
        organizationId: org,
        userId: actor.value,
        customerId: customerId.value,
        method: 'invoice_qr',
        campaignId: parsed.value.campaignId ? asId(parsed.value.campaignId) : null,
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
        invoiceAmount: invoice.grandTotal,
        invoiceDate: localDate(invoice.issuedAt, this.deps.config.defaultTimezone),
        fingerprint: invoice.fingerprint,
        fileIds: [],
        deviceId: parsed.value.deviceId ?? null,
        ip: parsed.value.ip ?? null,
        verified: true,
        importedSaleId: null,
      },
      ctx,
    );
  }
}

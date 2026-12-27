import { asId, err, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { RewardsErrors } from '../../domain/errors';
import { daysBetween, localDate } from '../../domain/time';
import {
  SubmitExternalClaimInputSchema,
  type ClaimSubmissionDto,
  type SubmitExternalClaimInput,
} from '../../contracts/claims';
import { type RewardsDeps } from '../deps';
import { moneyFrom, parseInput } from '../validate';
import { claimantOf, intakeClaim, verifyCaptcha, type IntakeDeps } from './claim-intake';

/**
 * Route 3: an invoice from other billing software (photo or PDF uploads plus number, amount, date).
 * The fingerprint (sales' algorithm) is matched against platform invoices and the business's imported
 * sales: a match auto-approves a low-risk claim, otherwise it goes to the review queue. OCR extraction
 * is designed (`InvoiceOcr` port, mock only) and built later.
 */
export class SubmitExternalClaimUseCase {
  constructor(private readonly deps: IntakeDeps & Pick<RewardsDeps, 'invoices' | 'fingerprints' | 'importedSales'>) {}

  async execute(input: SubmitExternalClaimInput, ctx: ActorContext): AsyncResult<ClaimSubmissionDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(SubmitExternalClaimInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const captcha = await verifyCaptcha(this.deps, v.captchaToken, v.ip ?? null);
    if (!captcha.ok) return captcha;
    const org = asId<'OrganizationId'>(v.organizationId);
    const age = daysBetween(v.invoiceDate, localDate(ctx.clock.now(), this.deps.config.defaultTimezone));
    if (age < -1 || age > this.deps.config.maxClaimAgeDays) {
      return err(RewardsErrors.ClaimInvoiceDateInvalid({ invoiceDate: v.invoiceDate }));
    }
    const customerId = await claimantOf(this.deps, org, actor.value);
    if (!customerId.ok) return customerId;
    const files = await this.deps.evidence.verify(org, actor.value, v.fileIds);
    if (!files.ok) return err(RewardsErrors.ClaimFilesInvalid({ cause: files.error.code }));
    const amount = moneyFrom(v.amount, this.deps.config.currency, 'amount');
    if (!amount.ok) return amount;
    const fingerprint = await this.deps.fingerprints.fingerprint({
      organizationId: org,
      invoiceNumber: v.invoiceNumber,
      grandTotal: amount.value,
      issuedOn: v.invoiceDate,
    });
    const platform = await this.deps.invoices.byNumber(org, v.invoiceNumber);
    if (!platform.ok) return platform;
    const invoice = platform.value !== null && platform.value.fingerprint === fingerprint ? platform.value : null;
    if (invoice?.voided) return err(RewardsErrors.ClaimInvoiceVoid({ invoiceId: invoice.id }));
    const imported = invoice === null ? await this.deps.importedSales.findByFingerprint(org, fingerprint) : null;
    if (imported !== null && !imported.ok) return imported;
    const sale = imported?.value ?? null;
    const importedSaleId = sale !== null && sale.matchedClaimId === null ? sale.id : null;
    return intakeClaim(
      this.deps,
      {
        organizationId: org,
        userId: actor.value,
        customerId: customerId.value,
        method: 'external_upload',
        campaignId: v.campaignId ? asId(v.campaignId) : null,
        invoiceId: invoice?.id ?? null,
        invoiceNumber: v.invoiceNumber,
        invoiceAmount: amount.value,
        invoiceDate: v.invoiceDate,
        fingerprint,
        fileIds: v.fileIds,
        deviceId: v.deviceId ?? null,
        ip: v.ip ?? null,
        verified: invoice !== null || importedSaleId !== null,
        importedSaleId,
      },
      ctx,
    );
  }
}

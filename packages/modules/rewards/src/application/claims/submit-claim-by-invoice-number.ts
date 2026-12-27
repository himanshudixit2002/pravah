import { asId, err, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { RewardsErrors } from '../../domain/errors';
import { localDate } from '../../domain/time';
import {
  SubmitClaimByInvoiceNumberInputSchema,
  type ClaimSubmissionDto,
  type SubmitClaimByInvoiceNumberInput,
} from '../../contracts/claims';
import { type RewardsDeps } from '../deps';
import { moneyFrom, parseInput } from '../validate';
import { claimantOf, intakeClaim, verifyCaptcha, type IntakeDeps } from './claim-intake';

/**
 * Route 2: business + invoice number + amount + date, matched against the business's invoices (exact
 * amount, same local date). CAPTCHA protects the public form; failed look-ups count against a per-
 * customer limit so invoice numbers cannot be probed.
 */
export class SubmitClaimByInvoiceNumberUseCase {
  constructor(private readonly deps: IntakeDeps & Pick<RewardsDeps, 'invoices'>) {}

  async execute(input: SubmitClaimByInvoiceNumberInput, ctx: ActorContext): AsyncResult<ClaimSubmissionDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(SubmitClaimByInvoiceNumberInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const captcha = await verifyCaptcha(this.deps, v.captchaToken, v.ip ?? null);
    if (!captcha.ok) return captcha;
    const org = asId<'OrganizationId'>(v.organizationId);
    const customerId = await claimantOf(this.deps, org, actor.value);
    if (!customerId.ok) return customerId;
    const probes = await this.deps.velocity.hit('customer', `lookup:${customerId.value}`, ctx.clock.now());
    if (!probes.ok) return probes;
    if (probes.value > this.deps.config.velocityLimits.customerPerDay) {
      return err(RewardsErrors.ClaimVelocityExceeded({ scope: 'customer' }));
    }
    const amount = moneyFrom(v.amount, this.deps.config.currency, 'amount');
    if (!amount.ok) return amount;
    const snapshot = await this.deps.invoices.byNumber(org, v.invoiceNumber);
    if (!snapshot.ok) return snapshot;
    const invoice = snapshot.value;
    if (invoice === null) return err(RewardsErrors.ClaimInvoiceNotFound({ invoiceNumber: v.invoiceNumber }));
    const issuedOn = localDate(invoice.issuedAt, this.deps.config.defaultTimezone);
    if (!invoice.grandTotal.equals(amount.value) || issuedOn !== v.invoiceDate) {
      return err(RewardsErrors.ClaimInvoiceMismatch({ invoiceNumber: v.invoiceNumber }));
    }
    if (invoice.voided) return err(RewardsErrors.ClaimInvoiceVoid({ invoiceId: invoice.id }));
    if (invoice.customerId !== null && invoice.customerId !== customerId.value) {
      return err(RewardsErrors.ClaimInvoiceMismatch({ reason: 'the invoice belongs to another customer' }));
    }
    return intakeClaim(
      this.deps,
      {
        organizationId: org,
        userId: actor.value,
        customerId: customerId.value,
        method: 'invoice_number',
        campaignId: v.campaignId ? asId(v.campaignId) : null,
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
        invoiceAmount: invoice.grandTotal,
        invoiceDate: issuedOn,
        fingerprint: invoice.fingerprint,
        fileIds: [],
        deviceId: v.deviceId ?? null,
        ip: v.ip ?? null,
        verified: true,
        importedSaleId: null,
      },
      ctx,
    );
  }
}

import {
  ok,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type Money,
  type OrganizationId,
} from '@pravah/kernel';
import { type InvoiceId } from '../domain/ids';
import { assessFlags, identityFlags, type FraudAssessment } from '../domain/referral/fraud';
import { type Referral } from '../domain/referral/referral';
import { type EngagementDeps } from './deps';
import { publishFrom } from './events';
import { blocklistFacts, reportReferralRisk } from './referral-support';

export interface QualifyingInvoiceFact {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly invoiceId: InvoiceId;
  readonly grandTotal: Money;
}

type QualifyDeps = Pick<
  EngagementDeps,
  | 'referrals'
  | 'programs'
  | 'customers'
  | 'blocklist'
  | 'riskSignals'
  | 'logger'
  | 'publisher'
  | 'ids'
>;

/**
 * QualifyReferral (handler of `InvoiceIssued`): the referred customer's first invoice at or above the
 * program minimum qualifies a pending referral, after the self-referral and blocklist rules run again
 * (contacts may have changed since the code was applied). Emits `ReferralCompleted`, on which rewards
 * grants both people.
 */
export class QualifyReferralUseCase {
  constructor(private readonly deps: QualifyDeps) {}

  async forInvoice(fact: QualifyingInvoiceFact, ctx: ActorContext): AsyncResult<Referral | null> {
    const found = await this.deps.referrals.findForReferred(fact.organizationId, fact.customerId);
    if (!found.ok) return found;
    const referral = found.value;
    if (referral?.status !== 'pending') return ok(null);
    const program = await this.deps.programs.find(fact.organizationId);
    if (!program.ok) return program;
    if (!program.value?.referral.enabled) return ok(null);
    const minimum = program.value.referral.minQualifyingInvoice;
    if (
      fact.grandTotal.currency.code !== minimum.currency.code ||
      fact.grandTotal.lessThan(minimum)
    ) {
      return ok(null);
    }
    const recheck = await this.recheck(fact.organizationId, referral);
    if (!recheck.ok) return recheck;
    const now = ctx.clock.now();
    if (recheck.value.blocked) {
      const rejected = referral.reject(recheck.value.flags, recheck.value.flags.join(','), now);
      if (!rejected.ok) return rejected;
      const saved = await this.deps.referrals.reject(referral);
      if (!saved.ok) return saved;
      await reportReferralRisk(this.deps, fact.organizationId, referral, recheck.value);
      return ok(saved.value);
    }
    const qualified = referral.qualify(fact.invoiceId, now);
    if (!qualified.ok) return qualified;
    const saved = await this.deps.referrals.qualify(referral);
    if (!saved.ok) return saved;
    await publishFrom(this.deps, ctx, [referral]);
    return ok(saved.value);
  }

  /** Self-referral and blocklist rules only: velocity and "new customer" were settled at apply time. */
  private async recheck(
    organizationId: OrganizationId,
    referral: Referral,
  ): AsyncResult<FraudAssessment> {
    const [referrer, referred] = await Promise.all([
      this.deps.customers.profile(organizationId, referral.referrerCustomerId),
      this.deps.customers.profile(organizationId, referral.referredCustomerId),
    ]);
    if (!referrer.ok) return referrer;
    if (!referred.ok) return referred;
    if (referrer.value === null || referred.value === null) {
      return ok({ flags: [], blocked: false, score: 0 });
    }
    const blocked = await blocklistFacts(this.deps, referral.referredDeviceId, referred.value);
    if (!blocked.ok) return blocked;
    return ok(
      assessFlags(
        identityFlags(
          { ...referrer.value, deviceId: null },
          { ...referred.value, deviceId: referral.referredDeviceId },
          blocked.value,
        ),
      ),
    );
  }
}

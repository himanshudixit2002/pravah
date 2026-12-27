import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ApplyReferralInputSchema,
  type ApplyReferralInput,
  type ReferralDto,
} from '../contracts/referrals';
import { EngagementErrors } from '../domain/errors';
import { normalizeReferralCode } from '../domain/referral/code';
import { assessReferral } from '../domain/referral/fraud';
import { Referral } from '../domain/referral/referral';
import { addDays } from '../domain/validation';
import { memberOrSelf, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toReferralDto } from './dto';
import { blocklistFacts, reportReferralRisk } from './referral-support';
import { parseInput } from './validate';

type ApplyDeps = Pick<
  EngagementDeps,
  'referrals' | 'programs' | 'customers' | 'blocklist' | 'riskSignals' | 'logger' | 'ids'
>;

/**
 * Applies a friend's code at signup or first purchase (the referred customer, or a member with
 * `customer.manage` at the counter). Runs the fraud rules first (self-referral by customer, phone,
 * email or device; blocklists; device reuse within the window; not a new customer; referrer limit) and
 * stores the referral either pending or already rejected, for audit. Suspicious ones also become a
 * platform risk signal. Server-side only: the write is service-role, so the checks cannot be skipped.
 */
export class ApplyReferralUseCase {
  constructor(private readonly deps: ApplyDeps) {}

  async execute(input: ApplyReferralInput, ctx: ActorContext): AsyncResult<ReferralDto> {
    const parsed = parseInput(ApplyReferralInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId = asId<'OrganizationId'>(parsed.value.organizationId);
    const who = await memberOrSelf(
      this.deps,
      ctx,
      organizationId,
      PERMISSIONS.customerManage,
      parsed.value.referredCustomerId === undefined
        ? undefined
        : asId(parsed.value.referredCustomerId),
    );
    if (!who.ok) return who;
    const program = await this.deps.programs.find(organizationId);
    if (!program.ok) return program;
    if (!program.value?.referral.enabled) return err(EngagementErrors.ReferralsDisabled());
    const settings = program.value.referral;
    const normalized = normalizeReferralCode(parsed.value.code);
    const code = normalized === null ? null : await this.deps.referrals.findCode(normalized);
    if (code !== null && !code.ok) return code;
    if (code?.value?.organizationId !== organizationId) {
      return err(EngagementErrors.ReferralCodeNotFound());
    }
    const referredId = who.value.customerId;
    const existing = await this.deps.referrals.findForReferred(organizationId, referredId);
    if (!existing.ok) return existing;
    if (existing.value !== null) return err(EngagementErrors.ReferralAlreadyReferred());
    const [referrer, referred] = await Promise.all([
      this.deps.customers.profile(organizationId, code.value.customerId),
      this.deps.customers.profile(organizationId, referredId),
    ]);
    if (!referrer.ok) return referrer;
    if (!referred.ok) return referred;
    if (referrer.value === null || referred.value === null)
      return err(EngagementErrors.ReferralCodeNotFound());
    const deviceId = parsed.value.deviceId ?? null;
    const now = ctx.clock.now();
    const visits = await this.deps.customers.visitCount(organizationId, referredId);
    if (!visits.ok) return visits;
    const deviceReferrals =
      deviceId === null
        ? ok(0)
        : await this.deps.referrals.countDeviceReferrals(
            organizationId,
            deviceId,
            addDays(now, -settings.velocityWindowDays),
          );
    if (!deviceReferrals.ok) return deviceReferrals;
    const referrerCount = await this.deps.referrals.countForReferrer(
      organizationId,
      code.value.customerId,
    );
    if (!referrerCount.ok) return referrerCount;
    const blocked = await blocklistFacts(this.deps, deviceId, referred.value);
    if (!blocked.ok) return blocked;
    const assessment = assessReferral({
      referrer: {
        customerId: referrer.value.customerId,
        phone: referrer.value.phone,
        email: referrer.value.email,
        deviceId: code.value.deviceId,
      },
      referred: {
        customerId: referredId,
        phone: referred.value.phone,
        email: referred.value.email,
        deviceId,
      },
      referredVisitCount: visits.value,
      deviceReferralsInWindow: deviceReferrals.value,
      referrerReferralCount: referrerCount.value,
      blocklisted: blocked.value,
      settings,
    });
    const referral = Referral.apply({
      id: this.deps.ids.next<'ReferralId'>(),
      organizationId,
      code: code.value,
      referredCustomerId: referredId,
      referredDeviceId: deviceId,
      flags: assessment.flags,
      now,
    });
    const saved = await this.deps.referrals.insert(referral);
    if (!saved.ok) return saved;
    await reportReferralRisk(this.deps, organizationId, saved.value, assessment);
    return ok(toReferralDto(saved.value));
  }
}

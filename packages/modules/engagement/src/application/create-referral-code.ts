import {
  asId,
  ensureFeature,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
} from '@pravah/kernel';
import {
  CreateReferralCodeInputSchema,
  type CreateReferralCodeInput,
  type ReferralLinkDto,
} from '../contracts/referrals';
import { EngagementErrors } from '../domain/errors';
import { generateReferralCode, referralLink } from '../domain/referral/code';
import { memberOrSelf, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toReferralLinkDto } from './dto';
import { parseInput, withRetries } from './validate';

/**
 * A customer's referral code and share link with one business (the customer, or a member with
 * `loyalty.manage`). Idempotent: an existing code is returned. Codes come from the `RandomnessSource`
 * port in the friendly alphabet; a collision with another code is retried with a fresh one.
 */
export class CreateReferralCodeUseCase {
  constructor(
    private readonly deps: Pick<
      EngagementDeps,
      'referrals' | 'programs' | 'customers' | 'entitlements' | 'ids' | 'random' | 'config'
    >,
  ) {}

  async execute(input: CreateReferralCodeInput, ctx: ActorContext): AsyncResult<ReferralLinkDto> {
    const parsed = parseInput(CreateReferralCodeInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId = asId<'OrganizationId'>(parsed.value.organizationId);
    const who = await memberOrSelf(
      this.deps,
      ctx,
      organizationId,
      PERMISSIONS.loyaltyManage,
      parsed.value.customerId === undefined ? undefined : asId(parsed.value.customerId),
    );
    if (!who.ok) return who;
    const feature = await ensureFeature(this.deps.entitlements, organizationId, 'referrals');
    if (!feature.ok) return feature;
    const program = await this.deps.programs.find(organizationId);
    if (!program.ok) return program;
    if (!program.value?.referral.enabled) return err(EngagementErrors.ReferralsDisabled());
    const existing = await this.deps.referrals.findCodeForCustomer(
      organizationId,
      who.value.customerId,
    );
    if (!existing.ok) return existing;
    if (existing.value !== null) {
      return ok(
        toReferralLinkDto(
          existing.value,
          referralLink(this.deps.config.referralBaseUrl, existing.value.code),
        ),
      );
    }
    const created = await withRetries(
      Math.max(this.deps.config.writeRetries, 5),
      (e: DomainError) => e.code === 'CONFLICT',
      () => {
        const code = generateReferralCode(this.deps.random);
        return this.deps.referrals.insertCode({
          id: this.deps.ids.next<'ReferralCodeId'>(),
          organizationId,
          customerId: who.value.customerId,
          code,
          linkSlug: code.toLowerCase(),
          deviceId: parsed.value.deviceId ?? null,
          createdAt: ctx.clock.now(),
        });
      },
    );
    if (!created.ok) return created;
    return ok(
      toReferralLinkDto(
        created.value,
        referralLink(this.deps.config.referralBaseUrl, created.value.code),
      ),
    );
  }
}

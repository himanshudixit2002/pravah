import {
  asId,
  err,
  normalizePageRequest,
  ok,
  requirePermission,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type PageDto } from '../../contracts/common';
import {
  GetReferralLinkInputSchema,
  ListReferralsInputSchema,
  type GetReferralLinkInput,
  type ListReferralsInput,
  type ReferralDto,
  type ReferralLinkDto,
} from '../../contracts/referrals';
import { EngagementErrors } from '../../domain/errors';
import { referralLink } from '../../domain/referral/code';
import { memberOrSelf, PERMISSIONS } from '../access';
import { type EngagementDeps } from '../deps';
import { pageDto, toReferralDto, toReferralLinkDto } from '../dto';
import { parseInput } from '../validate';

/** The share link of an existing referral code (`CreateReferralCode` makes one). */
export class GetReferralLinkQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'referrals' | 'customers' | 'config'>) {}

  async execute(input: GetReferralLinkInput, ctx: ActorContext): AsyncResult<ReferralLinkDto> {
    const parsed = parseInput(GetReferralLinkInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId = asId<'OrganizationId'>(parsed.value.organizationId);
    const who = await memberOrSelf(
      this.deps,
      ctx,
      organizationId,
      PERMISSIONS.customerView,
      parsed.value.customerId === undefined ? undefined : asId(parsed.value.customerId),
    );
    if (!who.ok) return who;
    const code = await this.deps.referrals.findCodeForCustomer(
      organizationId,
      who.value.customerId,
    );
    if (!code.ok) return code;
    if (code.value === null) return err(EngagementErrors.ReferralCodeNotFound());
    return ok(
      toReferralLinkDto(
        code.value,
        referralLink(this.deps.config.referralBaseUrl, code.value.code),
      ),
    );
  }
}

/** The organization's referrals with their status and fraud flags (`customer.view`). */
export class ListReferralsQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'referrals'>) {}

  async execute(input: ListReferralsInput, ctx: ActorContext): AsyncResult<PageDto<ReferralDto>> {
    const allowed = requirePermission(ctx, PERMISSIONS.customerView);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListReferralsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.referrals.list({
      organizationId: orgId.value,
      status: parsed.value.status,
      page: normalizePageRequest(parsed.value),
    });
    if (!page.ok) return page;
    return ok(pageDto(page.value, toReferralDto));
  }
}

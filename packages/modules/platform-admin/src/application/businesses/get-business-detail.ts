import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { PlatformAdminErrors } from '../../domain/errors';
import {
  GetBusinessDetailInputSchema,
  type BusinessDetailDto,
  type GetBusinessDetailInput,
} from '../../contracts/businesses';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import {
  toAdminActionDto,
  toBusinessPlanDto,
  toBusinessSummaryDto,
  toUsageMeterDto,
  toVerificationDto,
} from '../dto';
import { parseInput } from '../validate';

const RECENT_VERIFICATIONS = 5;
const RECENT_ACTIONS = 10;

/**
 * The detail drawer: the business with its counts, plan and usage from billing-plans, the latest
 * verification requests and the last admin actions taken on it. Billing is read through its public
 * API; if it fails the drawer still opens without plan and usage, and the failure is logged.
 */
export class GetBusinessDetailQuery {
  constructor(
    private readonly deps: Pick<
      PlatformAdminDeps,
      'businesses' | 'billing' | 'verifications' | 'actions'
    >,
  ) {}

  async execute(input: GetBusinessDetailInput, ctx: ActorContext): AsyncResult<BusinessDetailDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(GetBusinessDetailInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId = asId<'OrganizationId'>(parsed.value.organizationId);
    const overview = await this.deps.businesses.overview(organizationId);
    if (!overview.ok) return overview;
    if (overview.value === null)
      return err(PlatformAdminErrors.BusinessNotFound({ organizationId }));
    const [plan, usage, verifications, actions] = await Promise.all([
      this.deps.billing.planOf(organizationId, ctx),
      this.deps.billing.usageOf(organizationId, ctx),
      this.deps.verifications.list(
        { status: 'all', organizationId },
        { limit: RECENT_VERIFICATIONS },
      ),
      this.deps.actions.list({ organizationId }, { limit: RECENT_ACTIONS }),
    ]);
    if (!verifications.ok) return verifications;
    if (!actions.ok) return actions;
    if (!plan.ok || !usage.ok) {
      ctx.logger.warn('billing unavailable for business detail', {
        organizationId,
        error: (plan.ok ? null : plan.error.code) ?? (usage.ok ? null : usage.error.code),
      });
    }
    const o = overview.value;
    return ok({
      business: toBusinessSummaryDto(o.business),
      branchCount: o.branchCount,
      suspendedMemberCount: o.suspendedMemberCount,
      pendingVerificationId: o.pendingVerificationId,
      openModerationCases: o.openModerationCases,
      openRiskSignals: o.openRiskSignals,
      closureRequestedAt: o.closureRequestedAt === null ? null : o.closureRequestedAt.toISOString(),
      suspensionReason: o.suspensionReason,
      plan: plan.ok && plan.value !== null ? toBusinessPlanDto(plan.value) : null,
      usage: usage.ok ? usage.value.map(toUsageMeterDto) : [],
      verifications: verifications.value.items.map(toVerificationDto),
      recentActions: actions.value.items.map(toAdminActionDto),
    });
  }
}

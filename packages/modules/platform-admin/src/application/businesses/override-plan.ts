import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { ADMIN_ACTIONS } from '../../domain/admin-action';
import { PlatformAdminErrors } from '../../domain/errors';
import {
  OverridePlanInputSchema,
  type BusinessPlanDto,
  type OverridePlanInput,
} from '../../contracts/businesses';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toBusinessPlanDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Puts a business on a plan (complimentary, fresh period) through billing-plans' public API
 * (`AdminOverrideSubscriptionUseCase`). Billing publishes `SubscriptionChanged` with reason
 * `admin_override`, which the audit log records centrally (ADR-0122), so this use case only adds
 * the row to the admin action log; it never writes a second audit entry for the same fact.
 */
export class OverridePlanUseCase {
  constructor(
    private readonly deps: Pick<PlatformAdminDeps, 'businesses' | 'billing' | 'actions'>,
  ) {}

  async execute(input: OverridePlanInput, ctx: ActorContext): AsyncResult<BusinessPlanDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(OverridePlanInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId = asId<'OrganizationId'>(parsed.value.organizationId);
    const business = await this.deps.businesses.findById(organizationId);
    if (!business.ok) return business;
    if (business.value === null)
      return err(PlatformAdminErrors.BusinessNotFound({ organizationId }));
    if (business.value.status === 'closed') {
      return err(PlatformAdminErrors.BusinessClosed({ organizationId }));
    }
    const plan = await this.deps.billing.overridePlan(
      {
        organizationId,
        planCode: parsed.value.planCode,
        reason: parsed.value.reason,
        billingCycle: parsed.value.billingCycle,
      },
      ctx,
    );
    if (!plan.ok) return plan;
    const logged = await this.deps.actions.record(
      {
        action: ADMIN_ACTIONS.planOverridden,
        targetType: 'organization',
        targetId: organizationId,
        organizationId,
        details: {
          previousPlanCode: business.value.planCode,
          planCode: plan.value.planCode,
          billingCycle: plan.value.billingCycle,
          reason: parsed.value.reason,
        },
      },
      writeMeta(ctx, admin.value),
    );
    if (!logged.ok) return logged;
    return ok(toBusinessPlanDto(plan.value));
  }
}

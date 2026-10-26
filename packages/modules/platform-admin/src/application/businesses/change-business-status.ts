import {
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type BusinessSummary, type StatusChange } from '../../domain/business';
import { PlatformAdminErrors } from '../../domain/errors';
import { type BusinessSummaryDto } from '../../contracts/businesses';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toBusinessSummaryDto } from '../dto';
import { eventIdOf, publishAll, stampEvents } from '../events';

type Planner = (
  business: Pick<BusinessSummary, 'id' | 'status'>,
  reason: string,
  by: UserId,
  at: Date,
) => Result<StatusChange, DomainError>;

/**
 * Shared flow of `SuspendBusiness` and `ReactivateBusiness`: load, plan the transition in the
 * domain, stamp the event (its id links the audit entry), write atomically, publish.
 */
export async function changeBusinessStatus(
  deps: Pick<PlatformAdminDeps, 'businesses' | 'publisher' | 'ids'>,
  input: { readonly organizationId: string; readonly reason: string },
  ctx: ActorContext,
  plan: Planner,
): AsyncResult<BusinessSummaryDto> {
  const admin = requireAdmin(ctx);
  if (!admin.ok) return admin;
  const organizationId = asId<'OrganizationId'>(input.organizationId);
  const business = await deps.businesses.findById(organizationId);
  if (!business.ok) return business;
  if (business.value === null) return err(PlatformAdminErrors.BusinessNotFound({ organizationId }));
  const change = plan(business.value, input.reason, admin.value, ctx.clock.now());
  if (!change.ok) return change;
  const envelopes = stampEvents([change.value.event], ctx, deps.ids, organizationId);
  const saved = await deps.businesses.changeStatus(
    change.value,
    writeMeta(ctx, admin.value, eventIdOf(envelopes, change.value.event.name)),
  );
  if (!saved.ok) return saved;
  await publishAll(deps.publisher, envelopes);
  return ok(toBusinessSummaryDto(saved.value));
}

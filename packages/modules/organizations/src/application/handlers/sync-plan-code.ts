import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, err, ok } from '@pravah/kernel';
import { OrganizationErrors } from '../../domain/errors';
import { type OrganizationsDeps } from '../deps';

/**
 * billing-plans owns subscriptions; `organizations.plan_code` is a denormalised copy for fast reads.
 * The column is protected from profile saves, so the mirror goes through `setPlanCode`
 * (`org_set_plan_code` on Supabase).
 */
export function syncPlanCodeHandler(
  deps: Pick<OrganizationsDeps, 'organizations'>,
): EventHandler<'SubscriptionChanged'> {
  return defineHandler({
    name: 'organizations.syncPlanCode',
    event: 'SubscriptionChanged',
    async handle(event) {
      const { organizationId, toPlanCode } = event.payload;
      const id = asId<'OrganizationId'>(organizationId);
      const found = await deps.organizations.findById(id);
      if (!found.ok) return found;
      if (found.value === null)
        return err(OrganizationErrors.OrganizationNotFound({ organizationId }));
      if (found.value.props.planCode === toPlanCode) return ok();
      const mirrored = await deps.organizations.setPlanCode(id, toPlanCode);
      return mirrored.ok ? ok() : mirrored;
    },
  });
}

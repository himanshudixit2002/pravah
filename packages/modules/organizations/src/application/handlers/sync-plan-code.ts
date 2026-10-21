import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, err, ok } from '@pravah/kernel';
import { OrganizationErrors } from '../../domain/errors';
import { type OrganizationsDeps } from '../deps';

/** billing-plans owns subscriptions; `organizations.plan_code` is a denormalised copy for fast reads. */
export function syncPlanCodeHandler(
  deps: Pick<OrganizationsDeps, 'organizations'>,
): EventHandler<'SubscriptionChanged'> {
  return defineHandler({
    name: 'organizations.syncPlanCode',
    event: 'SubscriptionChanged',
    async handle(event) {
      const { organizationId, toPlanCode } = event.payload;
      const found = await deps.organizations.findById(asId<'OrganizationId'>(organizationId));
      if (!found.ok) return found;
      if (found.value === null)
        return err(OrganizationErrors.OrganizationNotFound({ organizationId }));
      if (found.value.props.planCode === toPlanCode) return ok();
      found.value.changePlan(toPlanCode);
      const saved = await deps.organizations.save(found.value);
      return saved.ok ? ok() : saved;
    },
  });
}

import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok } from '@pravah/kernel';
import { type EntitlementCache } from '../../domain/ports';

/** Drops the cached entitlements of the organization so the new plan applies at once. */
export function createSubscriptionChangedHandler(deps: {
  readonly cache: EntitlementCache;
}): EventHandler<'SubscriptionChanged'> {
  return defineHandler({
    name: 'billing-plans.invalidate-entitlements',
    event: 'SubscriptionChanged',
    handle(event) {
      deps.cache.invalidate(asId<'OrganizationId'>(event.payload.organizationId));
      return Promise.resolve(ok());
    },
  });
}

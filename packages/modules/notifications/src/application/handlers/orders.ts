import { defineHandler } from '@pravah/events';
import { ok } from '@pravah/kernel';
import { customerUser, done, organizationName, orgId, tracing, type HandlerDeps } from './support';

/** Customers follow every status change of their storefront order. */
export function createOrderStatusChangedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.order-status-changed',
    event: 'OrderStatusChanged',
    async handle(event) {
      const p = event.payload;
      const user = await customerUser(deps, p.customerId);
      if (!user.ok) return user;
      if (user.value === null) return ok();
      const name = await organizationName(deps, p.organizationId);
      if (!name.ok) return name;
      return done(
        await deps.service.notify({
          templateKey: 'order.status_changed',
          params: {
            orderId: p.orderId,
            organizationName: name.value,
            toStatus: p.toStatus,
            trackingUrl: p.trackingUrl,
          },
          userId: user.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `order.status:${p.orderId}:${p.toStatus}`,
          ...tracing(event),
        }),
      );
    },
  });
}

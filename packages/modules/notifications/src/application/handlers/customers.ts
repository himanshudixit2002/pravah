import { defineHandler } from '@pravah/events';
import { ok } from '@pravah/kernel';
import { customerUser, done, organizationName, orgId, tracing, type HandlerDeps } from './support';

/** Linked customers get their invoice the moment it is issued (walk-ins have no account to notify). */
export function createInvoiceIssuedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.invoice-issued',
    event: 'InvoiceIssued',
    async handle(event) {
      const p = event.payload;
      if (!p.customerId) return ok();
      const user = await customerUser(deps, p.customerId);
      if (!user.ok) return user;
      if (user.value === null) return ok();
      const name = await organizationName(deps, p.organizationId);
      if (!name.ok) return name;
      return done(
        await deps.service.notify({
          templateKey: 'invoice.issued',
          params: {
            invoiceId: p.invoiceId,
            invoiceNumber: p.invoiceNumber,
            organizationName: name.value,
            grandTotal: p.grandTotal,
          },
          userId: user.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `invoice.issued:${p.invoiceId}`,
          ...tracing(event),
        }),
      );
    },
  });
}

/** Followers (or a CRM segment) receive the announcement; marketplace already applied consent and caps. */
export function createAnnouncementPublishedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.announcement-published',
    event: 'AnnouncementPublished',
    async handle(event) {
      const p = event.payload;
      const audience =
        p.audience === 'segment' && p.segmentId
          ? await deps.segments.findSegmentUserIds(orgId(p.organizationId), p.segmentId)
          : await deps.followers.findFollowerUserIds(orgId(p.organizationId));
      if (!audience.ok) return audience;
      const name = await organizationName(deps, p.organizationId);
      if (!name.ok) return name;
      return done(
        await deps.service.notify({
          templateKey: 'announcement.published',
          params: {
            announcementId: p.announcementId,
            organizationId: p.organizationId,
            organizationName: name.value,
            title: p.title,
          },
          userIds: audience.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `announcement.published:${p.announcementId}`,
          ...tracing(event),
        }),
      );
    },
  });
}

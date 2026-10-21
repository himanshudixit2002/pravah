import { defineHandler } from '@pravah/events';
import { ok } from '@pravah/kernel';
import { customerUser, done, organizationName, orgId, tracing, type HandlerDeps } from './support';

/** The expiry nudge goes out this long before the voucher dies. */
export const VOUCHER_EXPIRY_LEAD_MS = 48 * 60 * 60 * 1000;
export const VOUCHER_REMINDER_DEDUPE_WINDOW_MS = 400 * 24 * 60 * 60 * 1000;

export function voucherExpiringDedupeKey(voucherId: string): string {
  return `voucher.expiring:${voucherId}`;
}

/** "You got a voucher" now, plus a scheduled "expiring soon" two days before expiry. */
export function createVoucherIssuedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.voucher-issued',
    event: 'VoucherIssued',
    async handle(event) {
      const p = event.payload;
      const user = await customerUser(deps, p.customerId);
      if (!user.ok) return user;
      if (user.value === null) return ok();
      const name = await organizationName(deps, p.organizationId);
      if (!name.ok) return name;
      const issued = await deps.service.notify({
        templateKey: 'voucher.issued',
        params: {
          voucherId: p.voucherId,
          organizationName: name.value,
          value: p.value,
          expiresAt: p.expiresAt,
        },
        userId: user.value,
        organizationId: orgId(p.organizationId),
        dedupeKey: `voucher.issued:${p.voucherId}`,
        ...tracing(event),
      });
      if (!issued.ok) return issued;
      if (!p.expiresAt) return ok();
      const remindAt = new Date(new Date(p.expiresAt).getTime() - VOUCHER_EXPIRY_LEAD_MS);
      if (remindAt.getTime() <= deps.systemContext.clock.now().getTime()) return ok();
      return done(
        await deps.service.notify({
          templateKey: 'voucher.expiring',
          params: {
            voucherId: p.voucherId,
            organizationName: name.value,
            value: p.value,
            expiresAt: p.expiresAt,
          },
          userId: user.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: voucherExpiringDedupeKey(p.voucherId),
          dedupeWindowMs: VOUCHER_REMINDER_DEDUPE_WINDOW_MS,
          scheduledFor: remindAt,
          ...tracing(event),
        }),
      );
    },
  });
}

/** Inbox only, and the pending expiry nudge (if any) is dropped. */
export function createVoucherExpiredHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.voucher-expired',
    event: 'VoucherExpired',
    async handle(event) {
      const p = event.payload;
      const user = await customerUser(deps, p.customerId);
      if (!user.ok) return user;
      if (user.value === null) return ok();
      const cancelled = await deps.service.cancelScheduled(
        user.value,
        voucherExpiringDedupeKey(p.voucherId),
      );
      if (!cancelled.ok) return cancelled;
      const name = await organizationName(deps, p.organizationId);
      if (!name.ok) return name;
      return done(
        await deps.service.notify({
          templateKey: 'voucher.expired',
          params: { voucherId: p.voucherId, organizationName: name.value },
          userId: user.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `voucher.expired:${p.voucherId}`,
          ...tracing(event),
        }),
      );
    },
  });
}

/** A redeemed voucher needs no expiry nudge. */
export function createVoucherRedeemedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.voucher-redeemed',
    event: 'VoucherRedeemed',
    async handle(event) {
      const user = await customerUser(deps, event.payload.customerId);
      if (!user.ok) return user;
      if (user.value === null) return ok();
      const cancelled = await deps.service.cancelScheduled(
        user.value,
        voucherExpiringDedupeKey(event.payload.voucherId),
      );
      return cancelled.ok ? ok() : cancelled;
    },
  });
}

/** Neither does a revoked one. */
export function createVoucherRevokedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.voucher-revoked',
    event: 'VoucherRevoked',
    async handle(event) {
      const user = await customerUser(deps, event.payload.customerId);
      if (!user.ok) return user;
      if (user.value === null) return ok();
      const cancelled = await deps.service.cancelScheduled(
        user.value,
        voucherExpiringDedupeKey(event.payload.voucherId),
      );
      return cancelled.ok ? ok() : cancelled;
    },
  });
}

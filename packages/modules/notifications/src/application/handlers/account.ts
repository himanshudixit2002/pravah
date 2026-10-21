import { defineHandler } from '@pravah/events';
import { ok } from '@pravah/kernel';
import { deepLinks } from '../../domain/deep-links';
import { done, organizationName, tracing, userId, type HandlerDeps } from './support';

/** Security alert: high priority, so it ignores quiet hours and goes to email too. */
export function createNewLoginDetectedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.new-login-detected',
    event: 'NewLoginDetected',
    async handle(event) {
      const p = event.payload;
      return done(
        await deps.service.notify({
          templateKey: 'login.new_device',
          params: { deviceLabel: p.deviceLabel, ipAddress: p.ipAddress, at: p.at },
          userId: userId(p.userId),
          dedupeKey: `login.new_device:${p.userId}:${p.sessionId}`,
          ...tracing(event),
        }),
      );
    },
  });
}

/** Turns a role key such as `store_manager` into "Store manager" for the invite copy. */
function roleName(roleKey: string): string {
  const words = roleKey.replace(/[_-]+/g, ' ').trim();
  return words.length === 0 ? 'Member' : words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * An invite addresses an email or phone, not a user. Existing accounts get the full treatment (inbox,
 * push, email) through `NotifyMemberInvited`; everyone else gets the accept link by email/SMS directly.
 */
export function createMemberInvitedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.member-invited',
    event: 'MemberInvited',
    async handle(event) {
      const p = event.payload;
      const inviteUrl = deepLinks.invite(p.token);
      const existing = await deps.contacts.findUserIdByContact({ email: p.email, phone: p.phone });
      if (!existing.ok) return existing;
      if (existing.value !== null) {
        return done(
          await deps.notifyMemberInvited.execute(
            {
              organizationId: p.organizationId,
              userId: existing.value,
              roleName: roleName(p.roleKey),
              invitedByName: null,
              inviteUrl,
              correlationId: event.correlationId,
            },
            { ...deps.systemContext, actorId: userId(p.invitedBy) },
          ),
        );
      }
      const name = await organizationName(deps, p.organizationId);
      if (!name.ok) return name;
      const sent = await deps.service.notifyContact({
        templateKey: 'member.invited',
        params: {
          organizationId: p.organizationId,
          organizationName: name.value,
          roleName: roleName(p.roleKey),
          invitedByName: null,
          inviteUrl,
        },
        email: p.email,
        phone: p.phone,
      });
      return sent.ok ? ok() : sent;
    },
  });
}

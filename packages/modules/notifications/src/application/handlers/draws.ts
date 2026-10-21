import { defineHandler } from '@pravah/events';
import { ok } from '@pravah/kernel';
import { customerUser, done, organizationName, orgId, tracing, type HandlerDeps } from './support';

/** Winners are nudged this long before their claim window closes. */
export const PRIZE_CLAIM_REMINDER_LEAD_MS = 24 * 60 * 60 * 1000;
export const PRIZE_REMINDER_DEDUPE_WINDOW_MS = 400 * 24 * 60 * 60 * 1000;

/** Scheduling the reminders is a job; the event just kicks it off for the current entrants. */
export function createDrawScheduledHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.draw-scheduled',
    event: 'DrawScheduled',
    async handle(event) {
      const p = event.payload;
      return done(
        await deps.scheduleDrawReminders.execute(
          {
            drawId: p.drawId,
            organizationId: p.organizationId,
            scheduledAt: p.scheduledAt,
            ...tracing(event),
          },
          deps.systemContext,
        ),
      );
    },
  });
}

/** Every participant learns the results are out; winners get their own announcement. */
export function createDrawCompletedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.draw-completed',
    event: 'DrawCompleted',
    async handle(event) {
      const p = event.payload;
      const participants = await deps.participants.findParticipantUserIds(p.drawId);
      if (!participants.ok) return participants;
      const name = await organizationName(deps, p.organizationId);
      if (!name.ok) return name;
      return done(
        await deps.service.notify({
          templateKey: 'draw.completed',
          params: { drawId: p.drawId, organizationName: name.value },
          userIds: participants.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `draw.completed:${p.drawId}`,
          ...tracing(event),
        }),
      );
    },
  });
}

/** High priority: a prize announcement ignores quiet hours. A claim reminder is scheduled when there is a deadline. */
export function createWinnerAnnouncedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.winner-announced',
    event: 'WinnerAnnounced',
    async handle(event) {
      const p = event.payload;
      const user = await customerUser(deps, p.customerId);
      if (!user.ok) return user;
      if (user.value === null) return ok();
      const name = await organizationName(deps, p.organizationId);
      if (!name.ok) return name;
      const announced = await deps.service.notify({
        templateKey: 'winner.announced',
        params: {
          drawId: p.drawId,
          winnerId: p.winnerId,
          organizationName: name.value,
          prizeName: p.prizeName,
          claimDeadline: p.claimDeadline,
        },
        userId: user.value,
        organizationId: orgId(p.organizationId),
        dedupeKey: `winner.announced:${p.winnerId}`,
        ...tracing(event),
      });
      if (!announced.ok) return announced;
      if (!p.claimDeadline) return ok();
      const remindAt = new Date(new Date(p.claimDeadline).getTime() - PRIZE_CLAIM_REMINDER_LEAD_MS);
      if (remindAt.getTime() <= deps.systemContext.clock.now().getTime()) return ok();
      return done(
        await deps.service.notify({
          templateKey: 'prize.claim_reminder',
          params: {
            drawId: p.drawId,
            winnerId: p.winnerId,
            organizationName: name.value,
            prizeName: p.prizeName,
            claimDeadline: p.claimDeadline,
          },
          userId: user.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `prize.claim_reminder:${p.winnerId}`,
          dedupeWindowMs: PRIZE_REMINDER_DEDUPE_WINDOW_MS,
          scheduledFor: remindAt,
          ...tracing(event),
        }),
      );
    },
  });
}

import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type DrawParticipantLookup, type OrganizationLookup } from '../../domain/ports';
import { requireDispatchAccess } from '../access';
import { type NotificationService, type NotifyReport } from '../notification-service';

export interface ScheduleDrawRemindersInput {
  readonly drawId: string;
  readonly organizationId: string;
  /** When the draw runs (ISO). */
  readonly scheduledAt: string;
  readonly correlationId?: string;
  readonly causationId?: string;
}

export interface ScheduleDrawRemindersDeps {
  readonly service: NotificationService;
  readonly participants: DrawParticipantLookup;
  readonly organizations: OrganizationLookup;
}

/** Participants hear about a draw an hour before it starts. */
export const DRAW_REMINDER_LEAD_MS = 60 * 60 * 1000;
/** Re-running the job (new entrants joined) must not nudge earlier participants twice. */
export const DRAW_REMINDER_DEDUPE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export function drawReminderDedupeKey(drawId: string): string {
  return `draw.reminder:${drawId}`;
}

/**
 * Job (also triggered by `DrawScheduled`): schedules the reminder for every current participant. Safe
 * to run repeatedly; only newcomers get a new row.
 */
export class ScheduleDrawRemindersUseCase {
  constructor(private readonly deps: ScheduleDrawRemindersDeps) {}

  async execute(input: ScheduleDrawRemindersInput, ctx: ActorContext): AsyncResult<NotifyReport> {
    const access = requireDispatchAccess(ctx);
    if (!access.ok) return access;
    const scheduledAt = new Date(input.scheduledAt);
    const now = ctx.clock.now();
    if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= now.getTime()) {
      return ok({ templateKey: 'draw.reminder', results: [] });
    }
    const organizationId = asId<'OrganizationId'>(input.organizationId);
    const [participants, organizations] = await Promise.all([
      this.deps.participants.findParticipantUserIds(input.drawId),
      this.deps.organizations.findSummaries([organizationId]),
    ]);
    if (!participants.ok) return participants;
    if (!organizations.ok) return organizations;
    const organizationName = organizations.value.get(organizationId)?.name ?? 'Pravah';
    const reminderAt = new Date(scheduledAt.getTime() - DRAW_REMINDER_LEAD_MS);
    return this.deps.service.notify({
      templateKey: 'draw.reminder',
      params: { drawId: input.drawId, organizationName, scheduledAt: scheduledAt.toISOString() },
      userIds: participants.value,
      organizationId,
      dedupeKey: drawReminderDedupeKey(input.drawId),
      dedupeWindowMs: DRAW_REMINDER_DEDUPE_WINDOW_MS,
      scheduledFor: reminderAt.getTime() > now.getTime() ? reminderAt : now,
      ...(input.correlationId ? { correlationId: input.correlationId } : {}),
      ...(input.causationId ? { causationId: input.causationId } : {}),
    });
  }
}

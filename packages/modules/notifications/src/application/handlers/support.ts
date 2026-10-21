import { type EventEnvelope } from '@pravah/events';
import {
  asId,
  ok,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import {
  type CustomerUserLookup,
  type DrawParticipantLookup,
  type FollowerLookup,
  type OrganizationLookup,
  type OrganizationMemberLookup,
  type SegmentAudienceLookup,
  type UserContactLookup,
} from '../../domain/ports';
import { type NotificationService, type NotifyReport } from '../notification-service';
import { type NotifyMemberInvitedUseCase } from '../use-cases/notify-member-invited';
import { type ScheduleDrawRemindersUseCase } from '../use-cases/schedule-draw-reminders';

/** Everything the handlers share. The composition root builds one of these per worker. */
export interface HandlerDeps {
  readonly service: NotificationService;
  readonly organizations: OrganizationLookup;
  readonly members: OrganizationMemberLookup;
  readonly customers: CustomerUserLookup;
  readonly followers: FollowerLookup;
  readonly segments: SegmentAudienceLookup;
  readonly participants: DrawParticipantLookup;
  readonly contacts: UserContactLookup;
  readonly scheduleDrawReminders: ScheduleDrawRemindersUseCase;
  readonly notifyMemberInvited: NotifyMemberInvitedUseCase;
  /** Service-role context the handlers pass to use cases. */
  readonly systemContext: ActorContext;
}

export const orgId = (value: string): OrganizationId => asId<'OrganizationId'>(value);
export const userId = (value: string): UserId => asId<'UserId'>(value);
export const customerId = (value: string): CustomerId => asId<'CustomerId'>(value);

/** Correlation flows from the triggering event; causation is that event. */
export function tracing(event: EventEnvelope): {
  correlationId: string;
  causationId: string;
} {
  return { correlationId: event.correlationId, causationId: event.id };
}

export async function organizationName(
  deps: HandlerDeps,
  organizationId: string,
): AsyncResult<string> {
  const found = await deps.organizations.findSummaries([orgId(organizationId)]);
  if (!found.ok) return found;
  return ok(found.value.get(orgId(organizationId))?.name ?? 'Pravah');
}

/** The user behind a customer record, or null when the customer never linked an account. */
export async function customerUser(
  deps: HandlerDeps,
  customer: string,
): AsyncResult<UserId | null> {
  const found = await deps.customers.findUserIds([customerId(customer)]);
  if (!found.ok) return found;
  return ok(found.value.get(customerId(customer)) ?? null);
}

export async function membersWith(
  deps: HandlerDeps,
  organizationId: string,
  permission: string,
): AsyncResult<readonly UserId[]> {
  return deps.members.findUserIdsWithPermission(orgId(organizationId), permission);
}

/** Handlers return `ok()` on success; a notify report is informational. */
export function done(result: Result<NotifyReport, DomainError>): Result<void, DomainError> {
  return result.ok ? ok() : result;
}

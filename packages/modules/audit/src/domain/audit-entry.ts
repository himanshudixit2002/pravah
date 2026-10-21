import {
  CommonErrors,
  err,
  isUuid,
  ok,
  type ActorContext,
  type Id,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { parseAction, parseSubjectId, parseSubjectType } from './actions';
import { computeShallowDiff, type ShallowDiff } from './diff';
import { AuditErrors } from './errors';
import { toJsonValue, type JsonValue } from './json';
import { redactSensitive } from './redaction';

export type AuditEntryId = Id<'AuditEntryId'>;

export const ACTOR_TYPES = ['user', 'service', 'system'] as const;
/** `user`: a signed-in person. `service`: a backend acting with the service role. `system`: automation (jobs, event handlers). */
export type ActorType = (typeof ACTOR_TYPES)[number];

/** What adapters persist; the store assigns the id. */
export interface NewAuditEntry {
  readonly organizationId: OrganizationId | null;
  readonly actorId: UserId | null;
  readonly actorType: ActorType;
  readonly action: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly before: JsonValue | null;
  readonly after: JsonValue | null;
  readonly diff: ShallowDiff | null;
  readonly ip: string | null;
  readonly device: string | null;
  readonly correlationId: string;
  readonly eventId: string | null;
  readonly occurredAt: Date;
}

export interface AuditEntry extends NewAuditEntry {
  readonly id: AuditEntryId;
}

export interface AuditActorOverride {
  readonly id: UserId | null;
  readonly type: ActorType;
}

/**
 * What a use case hands to the trail. Organization, actor, correlation id and time come from the
 * `ActorContext`; the overrides below are honoured only in a service context (see
 * `isServiceContext`), which is how event handlers record on behalf of the real actor.
 */
export interface AuditRecordInput {
  readonly action: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly before?: unknown;
  readonly after?: unknown;
  readonly ip?: string | null | undefined;
  readonly device?: string | null | undefined;
  readonly eventId?: string | null | undefined;
  readonly actor?: AuditActorOverride | undefined;
  readonly occurredAt?: Date | undefined;
}

export const IP_MAX_LENGTH = 45;
export const DEVICE_MAX_LENGTH = 500;

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^[0-9a-f:]+$/i;

export function isIpAddress(value: string): boolean {
  if (value.length === 0 || value.length > IP_MAX_LENGTH) return false;
  if (IPV4.test(value)) return true;
  if (!IPV6.test(value) || !value.includes(':')) return false;
  const doubleColons = value.split('::').length - 1;
  if (doubleColons > 1) return false;
  const groups = value.split(':').filter((g) => g.length > 0);
  return (
    groups.length <= 8 &&
    groups.every((g) => g.length <= 4) &&
    (doubleColons === 1 || groups.length === 8)
  );
}

/**
 * A context with every permission and no actor belongs to a worker or an edge function running
 * with the service role. Only such callers may say who acted and when; everybody else is the actor.
 */
export function isServiceContext(ctx: ActorContext): boolean {
  return ctx.permissions === '*' && ctx.actorId === null;
}

interface ResolvedActor {
  readonly actorId: UserId | null;
  readonly actorType: ActorType;
  readonly occurredAt: Date;
}

function resolveActor(input: AuditRecordInput, ctx: ActorContext): Result<ResolvedActor> {
  const now = ctx.clock.now();
  if (isServiceContext(ctx)) {
    const actorId = input.actor?.id ?? null;
    const actorType = input.actor?.type ?? (actorId === null ? 'service' : 'user');
    if (actorType === 'user' && actorId === null) {
      return err(
        CommonErrors.ValidationFailed({ field: 'actor', reason: 'user actors need an id' }),
      );
    }
    return ok({ actorId, actorType, occurredAt: new Date((input.occurredAt ?? now).getTime()) });
  }
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  if (ctx.organizationId === null && !ctx.isPlatformAdmin) {
    return err(AuditErrors.PlatformActionRequiresAdmin());
  }
  return ok({ actorId: ctx.actorId, actorType: 'user', occurredAt: now });
}

function parseIp(raw: string | null | undefined): Result<string | null> {
  if (raw === null || raw === undefined) return ok(null);
  const ip = raw.trim();
  if (ip.length === 0) return ok(null);
  return isIpAddress(ip) ? ok(ip) : err(AuditErrors.InvalidIpAddress({ ip: raw }));
}

function parseDevice(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const device = raw.trim();
  return device.length === 0 ? null : device.slice(0, DEVICE_MAX_LENGTH);
}

function parseEventId(raw: string | null | undefined): Result<string | null> {
  if (raw === null || raw === undefined) return ok(null);
  return isUuid(raw) ? ok(raw) : err(CommonErrors.ValidationFailed({ field: 'eventId' }));
}

/**
 * Validates the input, resolves the actor from the context, redacts secrets and computes the diff.
 * Every adapter runs this before persisting, so no sensitive value ever leaves the process.
 */
export function prepareAuditEntry(
  input: AuditRecordInput,
  ctx: ActorContext,
): Result<NewAuditEntry> {
  const action = parseAction(input.action);
  if (!action.ok) return action;
  const subjectType = parseSubjectType(input.subjectType);
  if (!subjectType.ok) return subjectType;
  const subjectId = parseSubjectId(input.subjectId);
  if (!subjectId.ok) return subjectId;
  const actor = resolveActor(input, ctx);
  if (!actor.ok) return actor;
  const beforeJson = toJsonValue(input.before);
  if (!beforeJson.ok) return beforeJson;
  const afterJson = toJsonValue(input.after);
  if (!afterJson.ok) return afterJson;
  const ip = parseIp(input.ip);
  if (!ip.ok) return ip;
  const eventId = parseEventId(input.eventId);
  if (!eventId.ok) return eventId;

  const before = redactSensitive(beforeJson.value);
  const after = redactSensitive(afterJson.value);
  return ok({
    organizationId: ctx.organizationId,
    actorId: actor.value.actorId,
    actorType: actor.value.actorType,
    action: action.value,
    subjectType: subjectType.value,
    subjectId: subjectId.value,
    before,
    after,
    diff: computeShallowDiff(before, after),
    ip: ip.value,
    device: parseDevice(input.device),
    correlationId: ctx.correlationId,
    eventId: eventId.value,
    occurredAt: actor.value.occurredAt,
  });
}

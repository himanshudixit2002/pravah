import {
  defineHandler,
  type AnyEventHandler,
  type EventHandler,
  type EventOf,
  type EventPayload,
} from '@pravah/events';
import {
  asId,
  createActorContext,
  ok,
  parseId,
  type Clock,
  type OrganizationId,
} from '@pravah/kernel';
import { type AuditRecordInput } from '../../domain/audit-entry';
import { type AuditTrail } from '../../domain/ports';

/** Catalog events the audit log records on its own, so producers need not call the trail as well. */
export const SENSITIVE_EVENT_NAMES = [
  'InvoiceVoided',
  'MemberRemoved',
  'PeriodLocked',
  'SubscriptionChanged',
  'VerificationDecided',
  'OrganizationSuspended',
  'ClaimApproved',
  'ClaimRejected',
  'DrawCompleted',
  'ReviewModerated',
] as const;
export type SensitiveEventName = (typeof SENSITIVE_EVENT_NAMES)[number];

export interface SensitiveEventMapping<N extends SensitiveEventName> {
  readonly action: string;
  readonly subjectType: string;
  subjectId(payload: EventPayload<N>): string;
  /** Who acted according to the payload, used when the envelope carries no actor. */
  actorHint?(payload: EventPayload<N>): string | null;
}

type MappingTable = { readonly [N in SensitiveEventName]: SensitiveEventMapping<N> };

export const SENSITIVE_EVENT_MAPPINGS: MappingTable = {
  InvoiceVoided: {
    action: 'invoice.voided',
    subjectType: 'invoice',
    subjectId: (p) => p.invoiceId,
  },
  MemberRemoved: {
    action: 'organization_member.removed',
    subjectType: 'organization_member',
    subjectId: (p) => p.userId,
  },
  PeriodLocked: {
    action: 'accounting_period.locked',
    subjectType: 'accounting_period',
    subjectId: (p) => p.periodId,
  },
  SubscriptionChanged: {
    action: 'subscription.changed',
    subjectType: 'subscription',
    subjectId: (p) => p.subscriptionId,
  },
  VerificationDecided: {
    action: 'verification.decided',
    subjectType: 'verification_request',
    subjectId: (p) => p.requestId,
    actorHint: (p) => p.decidedBy,
  },
  OrganizationSuspended: {
    action: 'organization.suspended',
    subjectType: 'organization',
    subjectId: (p) => p.organizationId,
    actorHint: (p) => p.suspendedBy,
  },
  ClaimApproved: {
    action: 'claim.approved',
    subjectType: 'claim',
    subjectId: (p) => p.claimId,
    actorHint: (p) => p.approvedBy,
  },
  ClaimRejected: {
    action: 'claim.rejected',
    subjectType: 'claim',
    subjectId: (p) => p.claimId,
    actorHint: (p) => p.rejectedBy,
  },
  DrawCompleted: { action: 'draw.completed', subjectType: 'draw', subjectId: (p) => p.drawId },
  ReviewModerated: {
    action: 'review.moderated',
    subjectType: 'review',
    subjectId: (p) => p.reviewId,
    actorHint: (p) => p.moderatedBy,
  },
};

export interface MappedSensitiveEvent {
  readonly organizationId: OrganizationId;
  readonly input: AuditRecordInput;
}

/**
 * Pure mapping from an event to a trail input. The payload is stored as `after` (redaction happens
 * in the trail); the event id makes a redelivered event a no-op instead of a duplicate entry.
 */
export function mapSensitiveEvent<N extends SensitiveEventName>(
  event: EventOf<N>,
): MappedSensitiveEvent {
  const mapping = SENSITIVE_EVENT_MAPPINGS[event.name] as SensitiveEventMapping<N>;
  const payload = event.payload;
  const hinted = mapping.actorHint?.(payload) ?? null;
  const actorId = parseId<'UserId'>(event.actorId) ?? parseId<'UserId'>(hinted);
  const organizationId = (payload as EventPayload<SensitiveEventName>).organizationId;
  return {
    organizationId: asId<'OrganizationId'>(organizationId),
    input: {
      action: mapping.action,
      subjectType: mapping.subjectType,
      subjectId: mapping.subjectId(payload),
      after: payload,
      eventId: event.id,
      occurredAt: new Date(event.occurredAt),
      actor: { id: actorId, type: actorId === null ? 'system' : 'user' },
    },
  };
}

export interface SensitiveEventHandlerDeps {
  readonly trail: AuditTrail;
  readonly clock: Clock;
}

export function sensitiveEventHandlerName(name: SensitiveEventName): string {
  return `audit.on${name}`;
}

/** One handler per event name, e.g. `audit.onInvoiceVoided`, running in the worker's service context. */
export function createSensitiveEventHandler<N extends SensitiveEventName>(
  name: N,
  deps: SensitiveEventHandlerDeps,
): EventHandler<N> {
  return defineHandler<N>({
    name: sensitiveEventHandlerName(name),
    event: name,
    async handle(event, context) {
      const mapped = mapSensitiveEvent(event);
      const ctx = createActorContext({
        organizationId: mapped.organizationId,
        permissions: '*',
        correlationId: event.correlationId,
        clock: deps.clock,
        logger: context.logger,
      });
      const recorded = await deps.trail.record(mapped.input, ctx);
      return recorded.ok ? ok() : recorded;
    },
  });
}

export function createSensitiveEventHandlers(deps: SensitiveEventHandlerDeps): AnyEventHandler[] {
  return SENSITIVE_EVENT_NAMES.map((name): AnyEventHandler =>
    createSensitiveEventHandler(name, deps),
  );
}

import {
  ClaimApproved,
  ClaimRejected,
  DrawCompleted,
  InvoiceVoided,
  MemberRemoved,
  OrganizationSuspended,
  PeriodLocked,
  ReviewModerated,
  SubscriptionChanged,
  VerificationDecided,
  type AnyDomainEvent,
  type EventMeta,
} from '@pravah/events';
import { CommonErrors, err, type ActorContext } from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness, nextId, resetIds } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { type AuditRecordInput } from '../../domain/audit-entry';
import { type AuditTrail } from '../../domain/ports';
import { InMemoryAuditTrail } from '../../infrastructure/in-memory-audit-trail';
import {
  SENSITIVE_EVENT_NAMES,
  createSensitiveEventHandler,
  createSensitiveEventHandlers,
  mapSensitiveEvent,
  sensitiveEventHandlerName,
} from './sensitive-events';

const ORG = WELL_KNOWN.organizationA;
const ADMIN = WELL_KNOWN.ownerB;
const AT = '2026-04-01T08:30:00.000Z';
const money = { amount: '1000', currency: 'INR' };

function meta(overrides: Partial<EventMeta> = {}): EventMeta {
  return {
    id: nextId(),
    occurredAt: new Date(AT),
    organizationId: ORG,
    correlationId: 'corr-ev',
    ...overrides,
  };
}

/** One sample per subscribed event, built through the catalog so payloads are always valid. */
function samples(): Record<(typeof SENSITIVE_EVENT_NAMES)[number], AnyDomainEvent> {
  return {
    InvoiceVoided: InvoiceVoided.create(
      {
        organizationId: ORG,
        invoiceId: nextId(),
        customerId: null,
        reason: 'duplicate',
        voidedAt: AT,
        grandTotal: money,
      },
      meta({ actorId: WELL_KNOWN.ownerA }),
    ),
    MemberRemoved: MemberRemoved.create({ organizationId: ORG, userId: WELL_KNOWN.ownerA }, meta()),
    PeriodLocked: PeriodLocked.create(
      { organizationId: ORG, periodId: nextId(), lockedAt: AT },
      meta(),
    ),
    SubscriptionChanged: SubscriptionChanged.create(
      {
        organizationId: ORG,
        subscriptionId: nextId(),
        fromPlanCode: 'starter',
        toPlanCode: 'growth',
        status: 'active',
        effectiveAt: AT,
        trialEndsAt: null,
        reason: 'upgrade',
      },
      meta(),
    ),
    VerificationDecided: VerificationDecided.create(
      {
        organizationId: ORG,
        requestId: nextId(),
        decision: 'approved',
        reason: null,
        decidedBy: ADMIN,
        decidedAt: AT,
      },
      meta(),
    ),
    OrganizationSuspended: OrganizationSuspended.create(
      { organizationId: ORG, reason: 'fraud', suspendedBy: ADMIN, suspendedAt: AT },
      meta(),
    ),
    ClaimApproved: ClaimApproved.create(
      {
        organizationId: ORG,
        claimId: nextId(),
        customerId: WELL_KNOWN.customer1,
        campaignId: null,
        invoiceId: null,
        approvedBy: 'risk-engine',
        approvedAt: AT,
      },
      meta(),
    ),
    ClaimRejected: ClaimRejected.create(
      {
        organizationId: ORG,
        claimId: nextId(),
        customerId: WELL_KNOWN.customer1,
        campaignId: null,
        reason: 'dup',
        rejectedBy: WELL_KNOWN.ownerA,
        rejectedAt: AT,
      },
      meta(),
    ),
    DrawCompleted: DrawCompleted.create(
      {
        organizationId: ORG,
        drawId: nextId(),
        campaignId: nextId(),
        completedAt: AT,
        entryCount: 2,
        winners: [
          {
            winnerId: nextId(),
            entryId: nextId(),
            customerId: WELL_KNOWN.customer1,
            prizeTierId: nextId(),
            prizeId: null,
            rank: 1,
            isAlternate: false,
          },
        ],
        verificationPath: '/draws/x/verify',
      },
      meta(),
    ),
    ReviewModerated: ReviewModerated.create(
      {
        organizationId: ORG,
        reviewId: nextId(),
        action: 'hidden',
        reason: null,
        moderatedBy: 'moderation-bot',
      },
      meta(),
    ),
  };
}

describe('mapSensitiveEvent', () => {
  beforeEach(resetIds);

  it('maps every subscribed event to an action, subject and actor', () => {
    const events = samples();
    const expected: Record<
      string,
      { action: string; subjectType: string; subjectKey: string; actor: string | null }
    > = {
      InvoiceVoided: {
        action: 'invoice.voided',
        subjectType: 'invoice',
        subjectKey: 'invoiceId',
        actor: WELL_KNOWN.ownerA,
      },
      MemberRemoved: {
        action: 'organization_member.removed',
        subjectType: 'organization_member',
        subjectKey: 'userId',
        actor: null,
      },
      PeriodLocked: {
        action: 'accounting_period.locked',
        subjectType: 'accounting_period',
        subjectKey: 'periodId',
        actor: null,
      },
      SubscriptionChanged: {
        action: 'subscription.changed',
        subjectType: 'subscription',
        subjectKey: 'subscriptionId',
        actor: null,
      },
      VerificationDecided: {
        action: 'verification.decided',
        subjectType: 'verification_request',
        subjectKey: 'requestId',
        actor: ADMIN,
      },
      OrganizationSuspended: {
        action: 'organization.suspended',
        subjectType: 'organization',
        subjectKey: 'organizationId',
        actor: ADMIN,
      },
      ClaimApproved: {
        action: 'claim.approved',
        subjectType: 'claim',
        subjectKey: 'claimId',
        actor: null,
      },
      ClaimRejected: {
        action: 'claim.rejected',
        subjectType: 'claim',
        subjectKey: 'claimId',
        actor: WELL_KNOWN.ownerA,
      },
      DrawCompleted: {
        action: 'draw.completed',
        subjectType: 'draw',
        subjectKey: 'drawId',
        actor: null,
      },
      ReviewModerated: {
        action: 'review.moderated',
        subjectType: 'review',
        subjectKey: 'reviewId',
        actor: null,
      },
    };
    for (const name of SENSITIVE_EVENT_NAMES) {
      const event = events[name];
      const want = expected[name];
      if (!want) throw new Error(name);
      const mapped = mapSensitiveEvent(event as never);
      const payload = event.payload as Record<string, unknown>;
      expect(mapped.organizationId, name).toBe(ORG);
      expect(mapped.input.action, name).toBe(want.action);
      expect(mapped.input.subjectType, name).toBe(want.subjectType);
      expect(mapped.input.subjectId, name).toBe(payload[want.subjectKey]);
      expect(mapped.input.after, name).toBe(event.payload);
      expect(mapped.input.eventId, name).toBe(event.id);
      expect(mapped.input.occurredAt?.toISOString(), name).toBe(AT);
      expect(mapped.input.actor, name).toEqual({
        id: want.actor,
        type: want.actor === null ? 'system' : 'user',
      });
    }
  });

  it('prefers the envelope actor over the payload hint', () => {
    const event = VerificationDecided.create(
      {
        organizationId: ORG,
        requestId: nextId(),
        decision: 'rejected',
        reason: 'docs',
        decidedBy: ADMIN,
        decidedAt: AT,
      },
      meta({ actorId: WELL_KNOWN.ownerA }),
    );
    expect(mapSensitiveEvent(event).input.actor).toEqual({ id: WELL_KNOWN.ownerA, type: 'user' });
  });
});

describe('createSensitiveEventHandlers', () => {
  beforeEach(resetIds);

  it('names handlers audit.on<Event> and records through the dispatcher once per event', async () => {
    const h = createTestHarness();
    const trail = new InMemoryAuditTrail({ clock: h.clock, ids: { next: nextId } });
    const handlers = createSensitiveEventHandlers({ trail, clock: h.clock });
    expect(handlers.map((x) => x.name)).toEqual(
      SENSITIVE_EVENT_NAMES.map(sensitiveEventHandlerName),
    );
    expect(handlers.map((x) => x.event)).toEqual([...SENSITIVE_EVENT_NAMES]);
    h.subscribe(handlers);
    const events = Object.values(samples());
    await h.bus.publish(events);
    expect(h.bus.reports.every((r) => r.allSucceeded)).toBe(true);
    expect(trail.entries.length).toBe(events.length);
    const voided = trail.entries.find((e) => e.action === 'invoice.voided');
    expect(voided?.organizationId).toBe(ORG);
    expect(voided?.actorId).toBe(WELL_KNOWN.ownerA);
    expect(voided?.actorType).toBe('user');
    expect(voided?.occurredAt.toISOString()).toBe(AT);
    expect(voided?.correlationId).toBe('corr-ev');
    expect(voided?.eventId).toBe(events[0]?.id);
    expect(voided?.after).toMatchObject({ reason: 'duplicate' });
    const draw = trail.entries.find((e) => e.action === 'draw.completed');
    expect(draw?.actorType).toBe('system');

    // Redelivery: the dispatcher skips, and even a direct second call is a no-op.
    const [first] = events;
    if (!first) throw new Error('no events');
    await h.bus.publish([first]);
    expect(h.bus.reports.at(-1)?.outcomes[0]?.status).toBe('skipped_duplicate');
    const direct = createSensitiveEventHandler('InvoiceVoided', { trail, clock: h.clock });
    const again = await direct.handle(first as never, { logger: h.logger, attempt: 2 });
    expect(again.ok).toBe(true);
    expect(trail.entries.length).toBe(events.length);
  });

  it('surfaces trail failures as handler errors', async () => {
    const h = createTestHarness();
    const failing: AuditTrail = {
      record: (_input: AuditRecordInput, _ctx: ActorContext) =>
        Promise.resolve(err(CommonErrors.Unexpected({ reason: 'db down' }))),
    };
    const handler = createSensitiveEventHandler('MemberRemoved', {
      trail: failing,
      clock: h.clock,
    });
    const result = await handler.handle(samples().MemberRemoved as never, {
      logger: h.logger,
      attempt: 1,
    });
    expect(!result.ok && result.error.code).toBe('UNEXPECTED');
  });
});

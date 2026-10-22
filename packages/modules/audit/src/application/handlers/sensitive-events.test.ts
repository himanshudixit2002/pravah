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
  type EventMeta,
  type EventOf,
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
  type MappedSensitiveEvent,
  type SensitiveEventName,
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

/** Each event keeps its own type, so the compiler checks samples and expectations per event. */
type SampleEvents = { readonly [N in SensitiveEventName]: EventOf<N> };

/** One sample per subscribed event, built through the catalog so payloads are always valid. */
function samples(): SampleEvents {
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

/** Maps one sample through the generic signature the handlers use, with `N` kept per event. */
function mapSample<N extends SensitiveEventName>(
  events: SampleEvents,
  name: N,
): MappedSensitiveEvent {
  return mapSensitiveEvent<N>(events[name]);
}

interface Expectation {
  readonly action: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly actor: string | null;
}

describe('mapSensitiveEvent', () => {
  beforeEach(resetIds);

  it('maps every subscribed event to an action, subject and actor', () => {
    const events = samples();
    // subject ids are read from each typed payload, so a renamed payload field fails to compile
    const expected: Readonly<Record<SensitiveEventName, Expectation>> = {
      InvoiceVoided: {
        action: 'invoice.voided',
        subjectType: 'invoice',
        subjectId: events.InvoiceVoided.payload.invoiceId,
        actor: WELL_KNOWN.ownerA,
      },
      MemberRemoved: {
        action: 'organization_member.removed',
        subjectType: 'organization_member',
        subjectId: events.MemberRemoved.payload.userId,
        actor: null,
      },
      PeriodLocked: {
        action: 'accounting_period.locked',
        subjectType: 'accounting_period',
        subjectId: events.PeriodLocked.payload.periodId,
        actor: null,
      },
      SubscriptionChanged: {
        action: 'subscription.changed',
        subjectType: 'subscription',
        subjectId: events.SubscriptionChanged.payload.subscriptionId,
        actor: null,
      },
      VerificationDecided: {
        action: 'verification.decided',
        subjectType: 'verification_request',
        subjectId: events.VerificationDecided.payload.requestId,
        actor: ADMIN,
      },
      OrganizationSuspended: {
        action: 'organization.suspended',
        subjectType: 'organization',
        subjectId: events.OrganizationSuspended.payload.organizationId,
        actor: ADMIN,
      },
      ClaimApproved: {
        action: 'claim.approved',
        subjectType: 'claim',
        subjectId: events.ClaimApproved.payload.claimId,
        actor: null,
      },
      ClaimRejected: {
        action: 'claim.rejected',
        subjectType: 'claim',
        subjectId: events.ClaimRejected.payload.claimId,
        actor: WELL_KNOWN.ownerA,
      },
      DrawCompleted: {
        action: 'draw.completed',
        subjectType: 'draw',
        subjectId: events.DrawCompleted.payload.drawId,
        actor: null,
      },
      ReviewModerated: {
        action: 'review.moderated',
        subjectType: 'review',
        subjectId: events.ReviewModerated.payload.reviewId,
        actor: null,
      },
    };
    for (const name of SENSITIVE_EVENT_NAMES) {
      const event = events[name];
      const want = expected[name];
      const mapped = mapSample(events, name);
      expect(mapped.organizationId, name).toBe(ORG);
      expect(mapped.input.action, name).toBe(want.action);
      expect(mapped.input.subjectType, name).toBe(want.subjectType);
      expect(mapped.input.subjectId, name).toBe(want.subjectId);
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
    const all = samples();
    const events = SENSITIVE_EVENT_NAMES.map((name) => all[name]);
    await h.bus.publish(events);
    expect(h.bus.reports.every((r) => r.allSucceeded)).toBe(true);
    expect(trail.entries.length).toBe(events.length);
    const voided = trail.entries.find((e) => e.action === 'invoice.voided');
    expect(voided?.organizationId).toBe(ORG);
    expect(voided?.actorId).toBe(WELL_KNOWN.ownerA);
    expect(voided?.actorType).toBe('user');
    expect(voided?.occurredAt.toISOString()).toBe(AT);
    expect(voided?.correlationId).toBe('corr-ev');
    expect(voided?.eventId).toBe(all.InvoiceVoided.id);
    expect(voided?.after).toMatchObject({ reason: 'duplicate' });
    const draw = trail.entries.find((e) => e.action === 'draw.completed');
    expect(draw?.actorType).toBe('system');

    // Redelivery: the dispatcher skips, and even a direct second call is a no-op.
    await h.bus.publish([all.InvoiceVoided]);
    expect(h.bus.reports.at(-1)?.outcomes[0]?.status).toBe('skipped_duplicate');
    const direct = createSensitiveEventHandler('InvoiceVoided', { trail, clock: h.clock });
    const again = await direct.handle(all.InvoiceVoided, { logger: h.logger, attempt: 2 });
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
    const result = await handler.handle(samples().MemberRemoved, {
      logger: h.logger,
      attempt: 1,
    });
    expect(!result.ok && result.error.code).toBe('UNEXPECTED');
  });
});

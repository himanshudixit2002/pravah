import { EventDispatcher, InMemoryProcessedEventStore } from '@pravah/events';
import { CommonErrors, asId } from '@pravah/kernel';
import {
  ORGANIZATION_EVENTS,
  ORGANIZATION_STATUSES,
  organizationStatusMachine,
} from '@pravah/organizations';
import { describe, expect, it } from 'vitest';
import { BUSINESS_EVENTS, BUSINESS_STATUSES, businessStatusMachine } from '../domain/business';
import { type InMemoryBillingGateway } from '../infrastructure/gateways/billing-gateway';
import { createPlatformAdminTestBed } from '../infrastructure/test-bed';

function bedWithBusinesses() {
  const bed = createPlatformAdminTestBed();
  const chai = bed.kit.business({
    slug: 'chai-point',
    displayName: 'Chai Point',
    planCode: 'growth',
    gstin: '27AAPFU0939F1ZV',
  });
  bed.clock.advance(1000);
  const salon = bed.kit.business({
    slug: 'glow-salon',
    displayName: 'Glow Salon',
    businessType: 'services',
  });
  bed.clock.advance(1000);
  const closed = bed.kit.business({ slug: 'old-shop', status: 'closed' });
  return { bed, chai, salon, closed };
}

describe('business status parity with organizations', () => {
  it('declares the same states, events and transitions as organizationStatusMachine', () => {
    expect([...BUSINESS_STATUSES]).toEqual([...ORGANIZATION_STATUSES]);
    expect([...BUSINESS_EVENTS]).toEqual([...ORGANIZATION_EVENTS]);
    for (const state of BUSINESS_STATUSES) {
      for (const event of BUSINESS_EVENTS) {
        expect(businessStatusMachine.transition(state, event)).toEqual(
          organizationStatusMachine.transition(state, event),
        );
      }
    }
  });
});

describe('SearchBusinesses', () => {
  it('lists newest first with keyset pages and member counts', async () => {
    const { bed, chai, salon, closed } = bedWithBusinesses();
    const first = await bed.module.queries.searchBusinesses.execute({ limit: 2 }, bed.adminCtx());
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.items.map((b) => b.id)).toEqual([closed.id, salon.id]);
    expect(first.value.items[0]?.memberCount).toBe(1);
    const second = await bed.module.queries.searchBusinesses.execute(
      { limit: 2, cursor: first.value.nextCursor },
      bed.adminCtx(),
    );
    expect(second.ok && second.value.items.map((b) => b.id)).toEqual([chai.id]);
    expect(second.ok && second.value.nextCursor).toBeNull();
  });

  it('filters by text, GSTIN, status, plan, type and verification', async () => {
    const { bed, chai, salon } = bedWithBusinesses();
    const search = async (
      input: Parameters<typeof bed.module.queries.searchBusinesses.execute>[0],
    ) => {
      const r = await bed.module.queries.searchBusinesses.execute(input, bed.adminCtx());
      return r.ok ? r.value.items.map((b) => b.slug) : r.error.code;
    };
    expect(await search({ query: 'GLOW' })).toEqual(['glow-salon']);
    expect(await search({ query: '27aapfu0939f1zv' })).toEqual(['chai-point']);
    expect(await search({ query: chai.id })).toEqual(['chai-point']);
    expect(await search({ status: 'closed' })).toEqual(['old-shop']);
    expect(await search({ planCode: 'growth' })).toEqual(['chai-point']);
    expect(await search({ businessType: 'services' })).toEqual([salon.slug]);
    expect(await search({ verified: true })).toEqual([]);
    expect(await search({ query: '' })).toHaveLength(3);
  });

  it('is for platform admins only and validates input', async () => {
    const { bed } = bedWithBusinesses();
    const member = bed.kit.user();
    const denied = await bed.module.queries.searchBusinesses.execute({}, bed.userCtx(member.id));
    expect(denied.ok || denied.error.code).toBe('FORBIDDEN');
    const anonymous = await bed.module.queries.searchBusinesses.execute(
      {},
      bed.userCtx(asId<'UserId'>(''), { actorId: null }),
    );
    expect(anonymous.ok || anonymous.error.code).toBe('UNAUTHENTICATED');
    const invalid = await bed.module.queries.searchBusinesses.execute({ limit: 0 }, bed.adminCtx());
    expect(invalid.ok || invalid.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('Suspend and reactivate', () => {
  it('suspends with a reason, removes member access and audits once with the event id', async () => {
    const { bed, chai } = bedWithBusinesses();
    bed.bus.attach(
      new EventDispatcher(bed.audit.handlers, new InMemoryProcessedEventStore(), bed.logger),
    );
    const result = await bed.module.useCases.suspendBusiness.execute(
      { organizationId: chai.id, reason: 'Selling counterfeit goods' },
      bed.adminCtx(),
    );
    expect(result.ok && result.value.status).toBe('suspended');
    expect(bed.db.isActiveMember(chai.id, chai.ownerUserId)).toBe(false);
    const [event] = bed.bus.ofName('OrganizationSuspended');
    expect(event?.payload).toEqual({
      organizationId: chai.id,
      reason: 'Selling counterfeit goods',
      suspendedBy: bed.adminId,
      suspendedAt: '2026-06-01T09:00:02.000Z',
    });
    // the adapter's in-transaction entry and audit.onOrganizationSuspended collapse into one
    const entries = bed.audit.trail.entries.filter((e) => e.action === 'organization.suspended');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      eventId: event?.id,
      actorId: bed.adminId,
      organizationId: chai.id,
    });
    expect(bed.db.adminActions.at(-1)).toMatchObject({
      action: 'organization.suspended',
      targetId: chai.id,
      auditEntryId: entries[0]?.id,
    });
    const detail = await bed.module.queries.getBusinessDetail.execute(
      { organizationId: chai.id },
      bed.adminCtx(),
    );
    expect(detail.ok && detail.value.suspensionReason).toBe('Selling counterfeit goods');
  });

  it('reactivates a suspended business and restores access', async () => {
    const { bed, chai } = bedWithBusinesses();
    await bed.module.useCases.suspendBusiness.execute(
      { organizationId: chai.id, reason: 'Fraud review' },
      bed.adminCtx(),
    );
    const back = await bed.module.useCases.reactivateBusiness.execute(
      { organizationId: chai.id, reason: 'Review cleared' },
      bed.adminCtx(),
    );
    expect(back.ok && back.value.status).toBe('active');
    expect(bed.db.isActiveMember(chai.id, chai.ownerUserId)).toBe(true);
    expect(bed.bus.ofName('OrganizationReactivated')).toHaveLength(1);
    expect(bed.audit.trail.entries.map((e) => e.action)).toContain('organization.reactivated');
  });

  it('refuses wrong states, missing reasons, unknown businesses and non-admins', async () => {
    const { bed, chai, closed } = bedWithBusinesses();
    const codes = await Promise.all([
      bed.module.useCases.reactivateBusiness.execute(
        { organizationId: chai.id, reason: 'Nothing to lift' },
        bed.adminCtx(),
      ),
      bed.module.useCases.suspendBusiness.execute(
        { organizationId: closed.id, reason: 'Closed already' },
        bed.adminCtx(),
      ),
      bed.module.useCases.suspendBusiness.execute(
        { organizationId: chai.id, reason: 'no' },
        bed.adminCtx(),
      ),
      bed.module.useCases.suspendBusiness.execute(
        { organizationId: '00000000-0000-4000-8000-0000000000ff', reason: 'Ghost' },
        bed.adminCtx(),
      ),
      bed.module.useCases.suspendBusiness.execute(
        { organizationId: chai.id, reason: 'Not mine to do' },
        bed.userCtx(chai.ownerUserId),
      ),
    ]);
    expect(codes.map((r) => (r.ok ? 'ok' : r.error.code))).toEqual([
      'INVALID_STATE_TRANSITION',
      'ADMIN_BUSINESS_CLOSED',
      'VALIDATION_FAILED',
      'ADMIN_BUSINESS_NOT_FOUND',
      'FORBIDDEN',
    ]);
    expect(bed.bus.published).toHaveLength(0);
    expect(bed.db.adminActions).toHaveLength(0);
  });
});

describe('GetBusinessDetail', () => {
  it('combines counts, plan, usage, verifications and recent actions', async () => {
    const { bed, chai } = bedWithBusinesses();
    const billing = bed.billing as InMemoryBillingGateway;
    billing.setPlan(chai.id, {
      planCode: 'growth',
      status: 'active',
      billingCycle: 'month',
      currentPeriodEnd: new Date('2026-07-01T00:00:00.000Z'),
      trialEndsAt: null,
      overrideReason: null,
    });
    billing.setUsage(chai.id, [{ key: 'products', limit: 50, used: 12, remaining: 38 }]);
    const staff = bed.kit.user();
    bed.kit.member(chai.id, staff.id, 'suspended');
    const pending = bed.kit.verification({ organizationId: chai.id });
    const detail = await bed.module.queries.getBusinessDetail.execute(
      { organizationId: chai.id },
      bed.adminCtx(),
    );
    expect(detail.ok).toBe(true);
    if (!detail.ok) return;
    expect(detail.value).toMatchObject({
      branchCount: 1,
      suspendedMemberCount: 1,
      pendingVerificationId: pending.id,
      openModerationCases: 0,
      openRiskSignals: 0,
      suspensionReason: null,
      plan: { planCode: 'growth', currentPeriodEnd: '2026-07-01T00:00:00.000Z' },
      usage: [{ key: 'products', limit: 50, used: 12, remaining: 38 }],
    });
    expect(detail.value.verifications.map((v) => v.id)).toEqual([pending.id]);
  });

  it('still opens when billing fails, logging the failure', async () => {
    const { bed, chai } = bedWithBusinesses();
    (bed.billing as InMemoryBillingGateway).failWith = CommonErrors.Unexpected({ message: 'down' });
    const detail = await bed.module.queries.getBusinessDetail.execute(
      { organizationId: chai.id },
      bed.adminCtx(),
    );
    expect(detail.ok && detail.value.plan).toBeNull();
    expect(detail.ok && detail.value.usage).toEqual([]);
    expect(
      bed.logger.records.some((r) => r.level === 'warn' && r.message.includes('billing')),
    ).toBe(true);
  });

  it('answers not found for unknown businesses', async () => {
    const { bed } = bedWithBusinesses();
    const missing = await bed.module.queries.getBusinessDetail.execute(
      { organizationId: '00000000-0000-4000-8000-0000000000ff' },
      bed.adminCtx(),
    );
    expect(missing.ok || missing.error.code).toBe('ADMIN_BUSINESS_NOT_FOUND');
  });
});

describe('OverridePlan', () => {
  it('overrides through billing and logs the admin action without its own audit entry', async () => {
    const { bed, chai } = bedWithBusinesses();
    const plan = await bed.module.useCases.overridePlan.execute(
      { organizationId: chai.id, planCode: 'pro', reason: 'Launch partner' },
      bed.adminCtx(),
    );
    expect(plan.ok && plan.value).toMatchObject({
      planCode: 'pro',
      overrideReason: 'Launch partner',
      billingCycle: 'month',
    });
    expect(bed.db.adminActions.at(-1)).toMatchObject({
      action: 'plan.overridden',
      targetId: chai.id,
      auditEntryId: null,
      details: { after: { previousPlanCode: 'growth', planCode: 'pro', reason: 'Launch partner' } },
    });
    expect(bed.audit.trail.entries).toHaveLength(0);
  });

  it('refuses closed businesses, unknown plans and short reasons', async () => {
    const { bed, chai, closed } = bedWithBusinesses();
    const results = await Promise.all([
      bed.module.useCases.overridePlan.execute(
        { organizationId: closed.id, planCode: 'pro', reason: 'Partner' },
        bed.adminCtx(),
      ),
      bed.module.useCases.overridePlan.execute(
        { organizationId: chai.id, planCode: 'platinum', reason: 'Partner' },
        bed.adminCtx(),
      ),
      bed.module.useCases.overridePlan.execute(
        { organizationId: chai.id, planCode: 'pro', reason: 'x' },
        bed.adminCtx(),
      ),
    ]);
    expect(results.map((r) => (r.ok ? 'ok' : r.error.code))).toEqual([
      'ADMIN_BUSINESS_CLOSED',
      'NOT_FOUND',
      'VALIDATION_FAILED',
    ]);
    expect(bed.db.adminActions).toHaveLength(0);
  });
});

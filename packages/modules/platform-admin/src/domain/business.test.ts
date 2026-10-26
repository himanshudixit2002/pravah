import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  BUSINESS_EVENTS,
  BUSINESS_STATUSES,
  businessStatusMachine,
  grantsMemberAccess,
  planReactivation,
  planSuspension,
} from './business';

const ORG = WELL_KNOWN.organizationA;
const ADMIN = WELL_KNOWN.ownerB;
const AT = new Date('2026-05-01T10:00:00.000Z');

describe('business status machine', () => {
  it('lets platform admins suspend active businesses and reactivate suspended ones only', () => {
    expect(businessStatusMachine.transition('active', 'suspend')).toEqual({
      ok: true,
      value: 'suspended',
    });
    expect(businessStatusMachine.transition('suspended', 'reactivate')).toEqual({
      ok: true,
      value: 'active',
    });
    expect(businessStatusMachine.canTransition('onboarding', 'suspend')).toBe(false);
    expect(businessStatusMachine.canTransition('active', 'reactivate')).toBe(false);
    expect(businessStatusMachine.isTerminal('closed')).toBe(true);
    for (const event of BUSINESS_EVENTS) {
      expect(businessStatusMachine.canTransition('closed', event)).toBe(false);
    }
  });

  it('grants member access only while onboarding or active', () => {
    expect(BUSINESS_STATUSES.filter(grantsMemberAccess)).toEqual(['onboarding', 'active']);
  });
});

describe('planSuspension', () => {
  it('moves an active business to suspended with OrganizationSuspended', () => {
    const planned = planSuspension({ id: ORG, status: 'active' }, '  Fake listings  ', ADMIN, AT);
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(planned.value).toMatchObject({
      from: 'active',
      to: 'suspended',
      reason: 'Fake listings',
    });
    expect(planned.value.event).toEqual({
      name: 'OrganizationSuspended',
      payload: {
        organizationId: ORG,
        reason: 'Fake listings',
        suspendedBy: ADMIN,
        suspendedAt: '2026-05-01T10:00:00.000Z',
      },
    });
  });

  it('needs a reason of at least three characters', () => {
    const planned = planSuspension({ id: ORG, status: 'active' }, ' x ', ADMIN, AT);
    expect(planned.ok || planned.error.code).toBe('ADMIN_REASON_REQUIRED');
  });

  it('refuses businesses that are not active', () => {
    const suspended = planSuspension({ id: ORG, status: 'suspended' }, 'Again', ADMIN, AT);
    expect(suspended.ok || suspended.error.code).toBe('INVALID_STATE_TRANSITION');
    const onboarding = planSuspension({ id: ORG, status: 'onboarding' }, 'Spam', ADMIN, AT);
    expect(onboarding.ok || onboarding.error.code).toBe('INVALID_STATE_TRANSITION');
    const closed = planSuspension({ id: ORG, status: 'closed' }, 'Spam', ADMIN, AT);
    expect(closed.ok || closed.error.code).toBe('ADMIN_BUSINESS_CLOSED');
  });
});

describe('planReactivation', () => {
  it('moves a suspended business back to active with OrganizationReactivated', () => {
    const planned = planReactivation(
      { id: ORG, status: 'suspended' },
      'Appeal accepted',
      ADMIN,
      AT,
    );
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(planned.value.to).toBe('active');
    expect(planned.value.event).toEqual({
      name: 'OrganizationReactivated',
      payload: {
        organizationId: ORG,
        reactivatedBy: ADMIN,
        reactivatedAt: '2026-05-01T10:00:00.000Z',
      },
    });
  });

  it('refuses active businesses and missing reasons', () => {
    const active = planReactivation({ id: ORG, status: 'active' }, 'Appeal', ADMIN, AT);
    expect(active.ok || active.error.code).toBe('INVALID_STATE_TRANSITION');
    const noReason = planReactivation({ id: ORG, status: 'suspended' }, '', ADMIN, AT);
    expect(noReason.ok || noReason.error.code).toBe('ADMIN_REASON_REQUIRED');
  });
});

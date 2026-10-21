import { OrganizationVerified, SubscriptionChanged, VerificationDecided } from '@pravah/events';
import { beforeEach, describe, expect, it } from 'vitest';
import { createOrganizationsTestKit, type OrganizationsTestKit } from '../infrastructure/test-kit';

const ADMIN = '00000000-0000-4000-8000-0000ffffad01';
const SUB = '77777777-7777-4777-8777-777777777777';

describe('event handlers', () => {
  let kit: OrganizationsTestKit;
  beforeEach(() => {
    kit = createOrganizationsTestKit();
    kit.subscribe(kit.module.handlers);
  });

  it('marks the organization verified on OrganizationVerified and on an approved decision', async () => {
    const org = await kit.seedOrganization();
    const at = '2026-05-01T00:00:00.000Z';
    await kit.bus.publish([
      OrganizationVerified.create(
        { organizationId: org.organizationId, verifiedAt: at },
        { id: kit.ids.next(), occurredAt: kit.clock.now() },
      ),
    ]);
    expect(kit.bus.reports.at(-1)?.allSucceeded).toBe(true);
    expect(kit.db.organizations.get(org.organizationId)?.verifiedAt?.toISOString()).toBe(at);
    const again = OrganizationVerified.create(
      { organizationId: org.organizationId, verifiedAt: at },
      { id: kit.ids.next(), occurredAt: kit.clock.now() },
    );
    await kit.bus.publish([again]);
    expect(kit.bus.reports.at(-1)?.outcomes[0]?.status).toBe('handled');

    const other = await kit.seedOrganization('other-shop');
    await kit.bus.publish([
      VerificationDecided.create(
        {
          organizationId: other.organizationId,
          requestId: kit.ids.next(),
          decision: 'rejected',
          reason: 'blurry',
          decidedBy: ADMIN,
          decidedAt: at,
        },
        { id: kit.ids.next(), occurredAt: kit.clock.now() },
      ),
    ]);
    expect(kit.db.organizations.get(other.organizationId)?.verifiedAt).toBeNull();
    await kit.bus.publish([
      VerificationDecided.create(
        {
          organizationId: other.organizationId,
          requestId: kit.ids.next(),
          decision: 'approved',
          reason: null,
          decidedBy: ADMIN,
          decidedAt: at,
        },
        { id: kit.ids.next(), occurredAt: kit.clock.now() },
      ),
    ]);
    expect(kit.db.organizations.get(other.organizationId)?.verifiedAt?.toISOString()).toBe(at);
  });

  it('syncs plan_code on SubscriptionChanged and reports unknown organizations', async () => {
    const org = await kit.seedOrganization();
    const event = (organizationId: string, toPlanCode: string) =>
      SubscriptionChanged.create(
        {
          organizationId,
          subscriptionId: SUB,
          fromPlanCode: 'starter',
          toPlanCode,
          status: 'active',
          effectiveAt: '2026-05-01T00:00:00.000Z',
          trialEndsAt: null,
          reason: 'upgrade',
        },
        { id: kit.ids.next(), occurredAt: kit.clock.now() },
      );
    await kit.bus.publish([event(org.organizationId, 'growth')]);
    expect(kit.db.organizations.get(org.organizationId)?.planCode).toBe('growth');
    await kit.bus.publish([event(org.organizationId, 'growth')]);
    expect(kit.bus.reports.at(-1)?.allSucceeded).toBe(true);
    await kit.bus.publish([event('99999999-9999-4999-8999-999999999999', 'growth')]);
    const report = kit.bus.reports.at(-1);
    expect(report?.allSucceeded).toBe(false);
    expect(report?.outcomes[0]?.errorCode).toBe('ORG_NOT_FOUND');
    expect(kit.module.handlers.map((h) => h.name)).toEqual([
      'organizations.markVerified',
      'organizations.applyVerificationDecision',
      'organizations.syncPlanCode',
    ]);
  });
});

import { CustomerMerged } from '@pravah/events';
import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { ORG_A, aProfile } from '../domain/testing/fixtures';
import { createMarketplaceTestKit } from '../infrastructure/test-kit';

const PUBLISH = ['announcement.publish', 'customer.view'];
const SEGMENT = asId<'SegmentId'>('70000000-0000-4000-8000-000000000001');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const customer = (n: number) => asId<'CustomerId'>(`cccccccc-0000-4000-8000-00000000000${n}`);
const user = (n: number) => asId<'UserId'>(`dddddddd-0000-4000-8000-00000000000${n}`);

async function setup() {
  const kit = createMarketplaceTestKit();
  await kit.seedBusiness(aProfile());
  kit.fakes.audience.set(ORG_A, SEGMENT, [
    { customerId: customer(1), userId: user(1), marketingConsent: true },
    { customerId: customer(2), userId: user(2), marketingConsent: false },
    { customerId: customer(3), userId: null, marketingConsent: true },
    { customerId: customer(4), userId: user(4), marketingConsent: true },
  ]);
  return kit;
}

function send(kit: Awaited<ReturnType<typeof setup>>, title: string) {
  return kit.module.useCases.sendTargetedMessage.execute(
    { segmentId: SEGMENT, title, body: 'Only for our regulars' },
    kit.member(ORG_A, PUBLISH),
  );
}

describe('SendTargetedMessage (consent + weekly cap of 2)', () => {
  it('reaches consenting, linked members and hands the segment to notifications', async () => {
    const kit = await setup();
    const sent = await send(kit, 'Regulars only');
    expect(sent.ok && sent.value).toMatchObject({
      status: 'published',
      audience: 'segment',
      segmentId: SEGMENT,
      delivery: {
        candidates: 4,
        recipients: 2,
        skippedNoConsent: 1,
        skippedNotLinked: 1,
        skippedCapped: 0,
      },
    });
    expect(kit.bus.ofName('AnnouncementPublished')[0]?.payload).toMatchObject({
      audience: 'segment',
      segmentId: SEGMENT,
    });
    const audience = await kit.module.segmentAudienceLookup.findSegmentUserIds(ORG_A, SEGMENT);
    expect(audience.ok && [...audience.value].sort()).toEqual([user(1), user(4)]);
  });

  it('skips customers who already got two targeted messages in the last seven days', async () => {
    const kit = await setup();
    expect((await send(kit, 'One')).ok).toBe(true);
    kit.clock.advance(2 * HOUR);
    expect((await send(kit, 'Two')).ok).toBe(true);
    kit.clock.advance(2 * HOUR);
    const third = await send(kit, 'Three');
    expect(third.ok && third.value.delivery).toMatchObject({ recipients: 0, skippedCapped: 2 });
    const audience = await kit.module.segmentAudienceLookup.findSegmentUserIds(ORG_A, SEGMENT);
    expect(audience.ok && audience.value).toEqual([]);
    kit.clock.advance(7 * DAY);
    const nextWeek = await send(kit, 'Four');
    expect(nextWeek.ok && nextWeek.value.delivery).toMatchObject({
      recipients: 2,
      skippedCapped: 0,
    });
  });

  it('refuses a second message to the segment within the hour, leaving it as a draft', async () => {
    const kit = await setup();
    await send(kit, 'First');
    kit.clock.advance(10 * 60_000);
    const refused = await send(kit, 'Too soon');
    expect(!refused.ok && refused.error.code).toBe('MARKETPLACE_SEGMENT_COOLDOWN');
    const drafts = await kit.module.queries.listAnnouncements.execute(
      { status: 'draft' },
      kit.member(ORG_A, []),
    );
    expect(drafts.ok && drafts.value.items.map((a) => a.title)).toEqual(['Too soon']);
  });

  it('fails for unknown segments and without permission', async () => {
    const kit = await setup();
    const unknown = await kit.module.useCases.sendTargetedMessage.execute(
      { segmentId: '70000000-0000-4000-8000-000000000099', title: 'x', body: 'y' },
      kit.member(ORG_A, PUBLISH),
    );
    expect(!unknown.ok && unknown.error.code).toBe('MARKETPLACE_SEGMENT_NOT_FOUND');
    const forbidden = await kit.module.useCases.sendTargetedMessage.execute(
      { segmentId: SEGMENT, title: 'x', body: 'y' },
      kit.member(ORG_A, ['campaign.view']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const noCrm = await kit.module.useCases.sendTargetedMessage.execute(
      { segmentId: SEGMENT, title: 'x', body: 'y' },
      kit.member(ORG_A, ['announcement.publish']),
    );
    expect(!noCrm.ok && noCrm.error.details).toMatchObject({ permission: 'customer.view' });
    const noCrmDraft = await kit.module.useCases.createAnnouncement.execute(
      { title: 'x', body: 'y', audience: 'segment', segmentId: SEGMENT },
      kit.member(ORG_A, ['announcement.publish']),
    );
    expect(!noCrmDraft.ok && noCrmDraft.error.code).toBe('FORBIDDEN');
  });

  it('folds merged customers into the survivor so the cap counts their history (ADR-0075)', async () => {
    const kit = await setup();
    kit.subscribe();
    kit.fakes.audience.set(ORG_A, SEGMENT, [
      { customerId: customer(1), userId: user(1), marketingConsent: true },
      { customerId: customer(5), userId: user(1), marketingConsent: true },
    ]);
    await send(kit, 'One');
    kit.clock.advance(2 * HOUR);
    kit.fakes.audience.set(ORG_A, SEGMENT, [
      { customerId: customer(5), userId: user(1), marketingConsent: true },
    ]);
    await send(kit, 'Two');
    const merge = CustomerMerged.create(
      { organizationId: ORG_A, survivorCustomerId: customer(1), mergedCustomerIds: [customer(5)] },
      { id: kit.ids.next(), occurredAt: kit.clock.now(), organizationId: ORG_A },
    );
    await kit.bus.publish([merge]);
    await kit.bus.publish([merge]);
    expect(kit.store.messageLog.map((r) => r.customerId)).toEqual([customer(1), customer(1)]);
    kit.clock.advance(2 * HOUR);
    kit.fakes.audience.set(ORG_A, SEGMENT, [
      { customerId: customer(1), userId: user(1), marketingConsent: true },
    ]);
    const third = await send(kit, 'Three');
    expect(third.ok && third.value.delivery).toMatchObject({ recipients: 0, skippedCapped: 1 });
  });
});

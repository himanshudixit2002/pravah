import { describe, expect, it } from 'vitest';
import { ORG_A, ORG_B, aProfile } from '../domain/testing/fixtures';
import { KIT_CUSTOMER, createMarketplaceTestKit } from '../infrastructure/test-kit';

const PUBLISH = ['announcement.publish'];
const HOUR = 3_600_000;

async function setup() {
  const kit = createMarketplaceTestKit();
  await kit.seedBusiness(aProfile());
  await kit.seedBusiness(
    aProfile({ organizationId: ORG_B, slug: 'sweet-tooth', displayName: 'Sweet Tooth' }),
  );
  return kit;
}

async function draft(kit: Awaited<ReturnType<typeof setup>>, title = 'Diwali sale') {
  const created = await kit.module.useCases.createAnnouncement.execute(
    { title, body: 'Flat 20% off on sweets', audience: 'followers' },
    kit.member(ORG_A, PUBLISH),
  );
  if (!created.ok) throw new Error(created.error.toString());
  return created.value;
}

describe('announcement lifecycle', () => {
  it('drafts, edits, schedules, unschedules and publishes with optimistic versions', async () => {
    const kit = await setup();
    const created = await draft(kit);
    expect(created).toMatchObject({
      status: 'draft',
      version: 1,
      audience: 'followers',
      delivery: null,
    });
    const edited = await kit.module.useCases.updateAnnouncement.execute(
      { announcementId: created.id, expectedVersion: 1, title: 'Diwali dhamaka' },
      kit.member(ORG_A, PUBLISH),
    );
    expect(edited.ok && edited.value).toMatchObject({ title: 'Diwali dhamaka', version: 2 });
    const at = new Date(kit.clock.now().getTime() + 2 * HOUR).toISOString();
    const scheduled = await kit.module.useCases.scheduleAnnouncement.execute(
      { announcementId: created.id, expectedVersion: 2, scheduledFor: at },
      kit.member(ORG_A, PUBLISH),
    );
    expect(scheduled.ok && scheduled.value).toMatchObject({
      status: 'scheduled',
      scheduledFor: at,
      version: 3,
    });
    const unscheduled = await kit.module.useCases.unscheduleAnnouncement.execute(
      { announcementId: created.id, expectedVersion: 3 },
      kit.member(ORG_A, PUBLISH),
    );
    expect(unscheduled.ok && unscheduled.value.status).toBe('draft');
    const published = await kit.module.useCases.publishAnnouncement.execute(
      { announcementId: created.id, expectedVersion: 4 },
      kit.member(ORG_A, PUBLISH),
    );
    expect(published.ok && published.value).toMatchObject({ status: 'published', version: 5 });
    expect(published.ok && published.value.delivery).toMatchObject({
      candidates: 0,
      recipients: 0,
    });
    expect(kit.bus.ofName('AnnouncementPublished').map((e) => e.payload)).toEqual([
      {
        organizationId: ORG_A,
        announcementId: created.id,
        title: 'Diwali dhamaka',
        publishedAt: kit.clock.now().toISOString(),
        audience: 'followers',
        segmentId: null,
      },
    ]);
  });

  it('refuses stale versions, other tenants and members without announcement.publish', async () => {
    const kit = await setup();
    const created = await draft(kit);
    const stale = await kit.module.useCases.publishAnnouncement.execute(
      { announcementId: created.id, expectedVersion: 7 },
      kit.member(ORG_A, PUBLISH),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const otherTenant = await kit.module.useCases.publishAnnouncement.execute(
      { announcementId: created.id, expectedVersion: 1 },
      kit.member(ORG_B, PUBLISH),
    );
    expect(!otherTenant.ok && otherTenant.error.code).toBe('MARKETPLACE_ANNOUNCEMENT_NOT_FOUND');
    const viewer = await kit.module.useCases.createAnnouncement.execute(
      { title: 'x', body: 'y', audience: 'followers' },
      kit.member(ORG_A, ['product.view']),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const pastSchedule = await kit.module.useCases.scheduleAnnouncement.execute(
      { announcementId: created.id, expectedVersion: 1, scheduledFor: '2020-01-01T00:00:00.000Z' },
      kit.member(ORG_A, PUBLISH),
    );
    expect(!pastSchedule.ok && pastSchedule.error.code).toBe('MARKETPLACE_SCHEDULE_IN_PAST');
  });

  it('publishes due announcements in the job and leaves the rest scheduled', async () => {
    const kit = await setup();
    const soon = await draft(kit, 'Soon');
    const later = await draft(kit, 'Later');
    const now = kit.clock.now().getTime();
    await kit.module.useCases.scheduleAnnouncement.execute(
      {
        announcementId: soon.id,
        expectedVersion: 1,
        scheduledFor: new Date(now + HOUR).toISOString(),
      },
      kit.member(ORG_A, PUBLISH),
    );
    await kit.module.useCases.scheduleAnnouncement.execute(
      {
        announcementId: later.id,
        expectedVersion: 1,
        scheduledFor: new Date(now + 5 * HOUR).toISOString(),
      },
      kit.member(ORG_A, PUBLISH),
    );
    const notService = await kit.module.useCases.publishDueAnnouncements.execute(
      {},
      kit.member(ORG_A, '*'),
    );
    expect(!notService.ok && notService.error.code).toBe('FORBIDDEN');
    kit.clock.advance(2 * HOUR);
    const report = await kit.module.useCases.publishDueAnnouncements.execute({}, kit.service());
    expect(report).toEqual({ ok: true, value: { published: [soon.id], failed: [] } });
    const listed = await kit.module.queries.listAnnouncements.execute(
      { status: 'scheduled' },
      kit.member(ORG_A, []),
    );
    expect(listed.ok && listed.value.items.map((a) => a.id)).toEqual([later.id]);
  });
});

describe('public announcements and the followers feed', () => {
  it('shows published follower announcements on the storefront and in followers feeds only', async () => {
    const kit = await setup();
    const shown = await draft(kit, 'Shown');
    await draft(kit, 'Still a draft');
    await kit.module.useCases.publishAnnouncement.execute(
      { announcementId: shown.id, expectedVersion: 1 },
      kit.member(ORG_A, PUBLISH),
    );
    const storefront = await kit.module.queries.listPublicAnnouncements.execute(
      { slug: 'chai-point' },
      kit.anonymous(),
    );
    expect(storefront.ok && storefront.value.items.map((a) => a.title)).toEqual(['Shown']);
    expect(storefront.ok && storefront.value.items[0]).toMatchObject({
      businessSlug: 'chai-point',
      path: '/b/chai-point',
    });
    const before = await kit.module.queries.getFollowersFeed.execute({}, kit.customer());
    expect(before.ok && before.value.items).toEqual([]);
    await kit.module.useCases.followBusiness.execute({ organizationId: ORG_A }, kit.customer());
    const after = await kit.module.queries.getFollowersFeed.execute({}, kit.customer(KIT_CUSTOMER));
    expect(after.ok && after.value.items.map((a) => a.title)).toEqual(['Shown']);
    const anonymousFeed = await kit.module.queries.getFollowersFeed.execute({}, kit.anonymous());
    expect(anonymousFeed.ok).toBe(false);
    const unknown = await kit.module.queries.listPublicAnnouncements.execute(
      { slug: 'nope' },
      kit.anonymous(),
    );
    expect(!unknown.ok && unknown.error.code).toBe('MARKETPLACE_BUSINESS_NOT_FOUND');
  });

  it('counts followers as the delivery audience of a follower announcement', async () => {
    const kit = await setup();
    await kit.module.useCases.followBusiness.execute({ organizationId: ORG_A }, kit.customer());
    const created = await draft(kit);
    const published = await kit.module.useCases.publishAnnouncement.execute(
      { announcementId: created.id, expectedVersion: 1 },
      kit.member(ORG_A, PUBLISH),
    );
    expect(published.ok && published.value.delivery).toEqual({
      candidates: 1,
      recipients: 1,
      skippedNoConsent: 0,
      skippedNotLinked: 0,
      skippedCapped: 0,
    });
  });
});

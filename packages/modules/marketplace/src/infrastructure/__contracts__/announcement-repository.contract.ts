import { asId, normalizePageRequest, type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { Announcement } from '../../domain/announcement';
import { type AnnouncementRepository } from '../../domain/ports';
import { type AudienceCandidate } from '../../domain/targeted-message';
import { type SegmentId } from '../../domain/types';

export interface AnnouncementRepositoryFixture {
  readonly announcements: AnnouncementRepository;
  /** A listed organization with a segment whose members are `seedSegment`'s candidates. */
  readonly organizationId: OrganizationId;
  readonly segmentId: SegmentId;
  seedSegment(candidates: readonly AudienceCandidate[]): Promise<void>;
  readonly now: Date;
}

const id = (n: number) => asId<'AnnouncementId'>(`54000000-0000-4000-8000-00000000000${n}`);
const customer = (n: number) => asId<'CustomerId'>(`55000000-0000-4000-8000-00000000000${n}`);
const user = (n: number) => asId<'UserId'>(`56000000-0000-4000-8000-00000000000${n}`);

function draft(
  f: AnnouncementRepositoryFixture,
  n: number,
  audience: 'followers' | 'segment' = 'followers',
): Announcement {
  const created = Announcement.create({
    id: id(n),
    organizationId: f.organizationId,
    title: `Announcement ${n}`,
    body: 'Body',
    audience,
    segmentId: audience === 'segment' ? f.segmentId : null,
    createdBy: null,
    now: new Date(f.now.getTime() + n * 1000),
  });
  if (!created.ok) throw new Error(created.error.toString());
  return created.value;
}

/** Every AnnouncementRepository adapter: versions, lists, the publish unit of work, public feeds. */
export const announcementRepositoryContract: ContractSuite<AnnouncementRepositoryFixture> = (
  factory,
) => {
  it('inserts, finds and saves under optimistic versions', async () => {
    const f = await factory();
    const inserted = await f.announcements.insert(draft(f, 1));
    expect(inserted.ok && inserted.value.props.version).toBe(1);
    const found = await f.announcements.findById(f.organizationId, id(1));
    if (!found.ok || found.value === null) throw new Error('inserted announcement missing');
    found.value.edit({ title: 'Edited' }, f.now);
    const saved = await f.announcements.save(found.value);
    expect(saved.ok && saved.value.props).toMatchObject({ title: 'Edited', version: 2 });
    const stale = await f.announcements.save(found.value);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });

  it('lists newest first by status and pages', async () => {
    const f = await factory();
    await f.announcements.insert(draft(f, 1));
    await f.announcements.insert(draft(f, 2));
    const first = await f.announcements.list(f.organizationId, {
      page: normalizePageRequest({ limit: 1 }),
    });
    expect(first.ok && first.value.items.map((a) => a.id)).toEqual([id(2)]);
    const cursor = first.ok ? (first.value.nextCursor ?? undefined) : undefined;
    const second = await f.announcements.list(f.organizationId, {
      page: normalizePageRequest({ limit: 1, cursor }),
    });
    expect(second.ok && second.value.items.map((a) => a.id)).toEqual([id(1)]);
    const published = await f.announcements.list(f.organizationId, {
      status: 'published',
      page: normalizePageRequest({}),
    });
    expect(published.ok && published.value.items).toEqual([]);
  });

  it('publishes to followers once and shows it in the public feed', async () => {
    const f = await factory();
    const saved = await f.announcements.insert(draft(f, 1));
    if (!saved.ok) throw new Error(saved.error.toString());
    saved.value.publish(f.now);
    const published = await f.announcements.publish(saved.value);
    expect(published.ok && published.value.props.status).toBe('published');
    const again = await f.announcements.publish(saved.value);
    expect(again.ok).toBe(false);
    const feed = await f.announcements.listPublic(f.organizationId, normalizePageRequest({}));
    expect(feed.ok && feed.value.items.map((a) => a.id)).toEqual([id(1)]);
  });

  it('applies consent, linked accounts and the weekly cap to a segment, then refuses within the hour', async () => {
    const f = await factory();
    await f.seedSegment([
      { customerId: customer(1), userId: user(1), marketingConsent: true },
      { customerId: customer(2), userId: user(2), marketingConsent: false },
      { customerId: customer(3), userId: null, marketingConsent: true },
    ]);
    const saved = await f.announcements.insert(draft(f, 1, 'segment'));
    if (!saved.ok) throw new Error(saved.error.toString());
    saved.value.publish(f.now);
    const published = await f.announcements.publish(saved.value);
    expect(published.ok && published.value.props.delivery).toEqual({
      candidates: 3,
      recipients: 1,
      skippedNoConsent: 1,
      skippedNotLinked: 1,
      skippedCapped: 0,
    });
    const second = await f.announcements.insert(draft(f, 2, 'segment'));
    if (!second.ok) throw new Error(second.error.toString());
    second.value.publish(f.now);
    const refused = await f.announcements.publish(second.value);
    expect(!refused.ok && refused.error.code).toBe('MARKETPLACE_SEGMENT_COOLDOWN');
    const feed = await f.announcements.listPublic(f.organizationId, normalizePageRequest({}));
    expect(feed.ok && feed.value.items).toEqual([]);
  });
};

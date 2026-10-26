import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { Announcement, announcementStatusMachine, isDue, isPublic } from './announcement';

const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const USER = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');
const ID = asId<'AnnouncementId'>('60000000-0000-4000-8000-000000000001');
const SEGMENT = '70000000-0000-4000-8000-000000000001';
const FILE = '40000000-0000-4000-8000-000000000001';
const NOW = new Date('2026-10-26T09:00:00.000Z');
const HOUR = 3_600_000;

function draft(overrides: Partial<Parameters<typeof Announcement.create>[0]> = {}): Announcement {
  const result = Announcement.create({
    id: ID,
    organizationId: ORG,
    title: '  Diwali sale  ',
    body: 'Flat 20% off on sweets',
    mediaFileIds: [FILE, FILE],
    audience: 'followers',
    createdBy: USER,
    now: NOW,
    ...overrides,
  });
  if (!result.ok) throw new Error(result.error.toString());
  return result.value;
}

describe('Announcement', () => {
  it('creates a trimmed draft for followers', () => {
    const a = draft();
    expect(a.props).toMatchObject({
      title: 'Diwali sale',
      status: 'draft',
      audience: 'followers',
      segmentId: null,
      mediaFileIds: [FILE],
      version: 1,
      delivery: null,
    });
    expect(a.pullEvents()).toEqual([]);
  });

  it('needs a segment for targeted messages and validates content', () => {
    const missing = Announcement.create({
      id: ID,
      organizationId: ORG,
      title: 'Hi',
      body: 'There',
      audience: 'segment',
      createdBy: USER,
      now: NOW,
    });
    expect(!missing.ok && missing.error.code).toBe('MARKETPLACE_SEGMENT_REQUIRED');
    const blank = Announcement.create({
      id: ID,
      organizationId: ORG,
      title: '  ',
      body: 'x',
      audience: 'followers',
      createdBy: USER,
      now: NOW,
    });
    expect(!blank.ok && blank.error.code).toBe('VALIDATION_FAILED');
    const tooMany = Announcement.create({
      id: ID,
      organizationId: ORG,
      title: 'Hi',
      body: 'x',
      audience: 'followers',
      mediaFileIds: [1, 2, 3, 4, 5].map((n) => `40000000-0000-4000-8000-00000000000${n}`),
      createdBy: USER,
      now: NOW,
    });
    expect(tooMany.ok).toBe(false);
    expect(draft({ audience: 'segment', segmentId: SEGMENT }).props.segmentId).toBe(SEGMENT);
  });

  it('edits drafts only, dropping the segment when the audience becomes followers', () => {
    const a = draft({ audience: 'segment', segmentId: SEGMENT });
    expect(a.edit({ audience: 'followers', title: 'New title' }, NOW).ok).toBe(true);
    expect(a.props).toMatchObject({ audience: 'followers', segmentId: null, title: 'New title' });
    expect(a.edit({ audience: 'segment' }, NOW).ok).toBe(false);
    expect(a.schedule(new Date(NOW.getTime() + HOUR), NOW).ok).toBe(true);
    const locked = a.edit({ body: 'changed' }, NOW);
    expect(!locked.ok && locked.error.code).toBe('MARKETPLACE_ANNOUNCEMENT_NOT_EDITABLE');
  });

  it('schedules in the future within 90 days, and unschedules back to draft', () => {
    const a = draft();
    const past = a.schedule(new Date(NOW.getTime() - 1), NOW);
    expect(!past.ok && past.error.code).toBe('MARKETPLACE_SCHEDULE_IN_PAST');
    const far = a.schedule(new Date(NOW.getTime() + 91 * 24 * HOUR), NOW);
    expect(!far.ok && far.error.code).toBe('MARKETPLACE_SCHEDULE_TOO_FAR');
    const at = new Date(NOW.getTime() + 2 * HOUR);
    expect(a.schedule(at, NOW).ok).toBe(true);
    expect(a.props).toMatchObject({ status: 'scheduled', scheduledFor: at });
    expect(isDue(a.props, NOW)).toBe(false);
    expect(isDue(a.props, at)).toBe(true);
    expect(a.unschedule(NOW).ok).toBe(true);
    expect(a.props).toMatchObject({ status: 'draft', scheduledFor: null });
    const again = a.unschedule(NOW);
    expect(!again.ok && again.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('publishes once and records AnnouncementPublished with the audience', () => {
    const a = draft({ audience: 'segment', segmentId: SEGMENT });
    expect(a.publish(NOW).ok).toBe(true);
    expect(a.props).toMatchObject({ status: 'published', publishedAt: NOW });
    expect(a.pullEvents()).toEqual([
      {
        name: 'AnnouncementPublished',
        payload: {
          organizationId: ORG,
          announcementId: ID,
          title: 'Diwali sale',
          publishedAt: NOW.toISOString(),
          audience: 'segment',
          segmentId: SEGMENT,
        },
      },
    ]);
    const twice = a.publish(NOW);
    expect(!twice.ok && twice.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(isPublic(a.props)).toBe(false);
  });

  it('only published follower announcements are public; published is terminal', () => {
    const a = draft();
    expect(isPublic(a.props)).toBe(false);
    a.publish(NOW);
    expect(isPublic(a.props)).toBe(true);
    expect(announcementStatusMachine.isTerminal('published')).toBe(true);
    expect(announcementStatusMachine.canTransition('scheduled', 'publish')).toBe(true);
  });
});

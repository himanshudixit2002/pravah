import { checkAnnouncement, type AnnouncementForm } from './announcement-form';

const now = new Date('2026-10-26T04:30:00.000Z');

function form(overrides: Partial<AnnouncementForm>): AnnouncementForm {
  return {
    title: 'Diwali sale',
    body: 'Flat 20% off on sweets till Sunday.',
    audience: 'followers',
    segmentId: null,
    schedule: 'now',
    ...overrides,
  };
}

describe('checkAnnouncement', () => {
  it('publishes to followers now with trimmed text', () => {
    const checked = checkAnnouncement(form({ title: '  Diwali sale ' }), now, 'idem-1');

    expect(checked).toEqual({
      ok: true,
      input: {
        idempotencyKey: 'idem-1',
        title: 'Diwali sale',
        body: 'Flat 20% off on sweets till Sunday.',
        audience: 'followers',
        segmentId: null,
        scheduledFor: null,
      },
    });
  });

  it('schedules relative to now', () => {
    const checked = checkAnnouncement(form({ schedule: 'inThreeHours' }), now, 'idem-2');

    expect(checked.ok && checked.input.scheduledFor).toBe('2026-10-26T07:30:00.000Z');
  });

  it('needs a segment for a segment audience and drops it for followers', () => {
    expect(checkAnnouncement(form({ audience: 'segment' }), now, 'k')).toEqual({
      ok: false,
      problems: ['segmentRequired'],
    });
    const followers = checkAnnouncement(form({ segmentId: 'seg-1' }), now, 'k');
    expect(followers.ok && followers.input.segmentId).toBeNull();
  });

  it('reports every missing or long field at once', () => {
    const checked = checkAnnouncement(form({ title: ' ', body: 'x'.repeat(2001) }), now, 'k');

    expect(checked).toEqual({ ok: false, problems: ['titleRequired', 'bodyTooLong'] });
  });
});

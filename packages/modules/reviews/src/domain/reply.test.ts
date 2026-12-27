import { describe, expect, it } from 'vitest';
import { Reply } from './reply';
import { REPLY_MAX_LENGTH } from './types';
import { FIXTURE } from './testing/fixtures';

const at = new Date('2026-04-03T10:00:00.000Z');
const later = new Date('2026-04-04T10:00:00.000Z');

function reply(body = 'Thank you for visiting!'): Reply {
  const created = Reply.create({
    reviewId: FIXTURE.review1,
    organizationId: FIXTURE.orgA,
    body,
    by: FIXTURE.other,
    at,
  });
  if (!created.ok) throw new Error(created.error.toString());
  return created.value;
}

describe('Reply', () => {
  it('creates a trimmed reply at version 1', () => {
    expect(reply('  Thanks!  ').props).toEqual({
      reviewId: FIXTURE.review1,
      organizationId: FIXTURE.orgA,
      body: 'Thanks!',
      repliedBy: FIXTURE.other,
      repliedAt: at,
      editedBy: null,
      editedAt: null,
      version: 1,
    });
  });

  it('requires a body of at most 2000 characters', () => {
    for (const body of ['', '   ', 'x'.repeat(REPLY_MAX_LENGTH + 1)]) {
      const created = Reply.create({
        reviewId: FIXTURE.review1,
        organizationId: FIXTURE.orgA,
        body,
        by: FIXTURE.other,
        at,
      });
      expect(!created.ok && created.error.details).toMatchObject({ field: 'body' });
    }
    expect(reply('x'.repeat(REPLY_MAX_LENGTH)).props.body).toHaveLength(REPLY_MAX_LENGTH);
  });

  it('edits the body, records who and when, and bumps the version', () => {
    const r = reply();
    expect(r.edit('We have fixed the AC, do come back.', FIXTURE.author, later)).toEqual({
      ok: true,
      value: true,
    });
    expect(r.props).toMatchObject({
      body: 'We have fixed the AC, do come back.',
      editedBy: FIXTURE.author,
      editedAt: later,
      repliedAt: at,
      version: 2,
    });
  });

  it('treats the same text as a no-op and refuses an empty edit', () => {
    const r = reply();
    expect(r.edit(' Thank you for visiting! ', FIXTURE.author, later)).toEqual({
      ok: true,
      value: false,
    });
    expect(r.props.version).toBe(1);
    expect(r.edit('  ', FIXTURE.author, later).ok).toBe(false);
    expect(Reply.rehydrate(r.props).props).toEqual(r.props);
  });
});

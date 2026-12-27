import { describe, expect, it } from 'vitest';
import { FIXTURE } from '../../domain/testing/fixtures';
import { parseRow } from './errors';
import {
  AggregateRowSchema,
  PublicReviewRowSchema,
  ReviewRecordRowSchema,
  ReviewRowSchema,
  toAggregate,
  toPublicView,
  toRecord,
  toReviewProps,
} from './rows';

/** A `reviews` row as PostgREST returns it (microsecond timestamps with an offset). */
export function reviewRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: FIXTURE.review1,
    organization_id: FIXTURE.orgA,
    subject_type: 'business',
    subject_id: FIXTURE.orgA,
    user_id: FIXTURE.author,
    customer_id: null,
    rating: 4,
    title: 'Lovely chai',
    body: null,
    photo_file_ids: [FIXTURE.photo1],
    invoice_id: null,
    verified_purchase: false,
    status: 'visible',
    removed_reason: null,
    removed_at: null,
    moderation_reason: null,
    moderated_by: null,
    moderated_at: null,
    edited_at: '2026-04-05T10:00:00.654321+00:00',
    edit_history: [
      {
        rating: 5,
        title: null,
        body: 'First take',
        photoFileIds: [],
        replacedAt: '2026-04-05T10:00:00.654Z',
      },
    ],
    helpful_count: 2,
    version: 2,
    created_at: '2026-04-01T09:00:00.123+00:00',
    updated_at: '2026-04-05T10:00:00.654321+00:00',
    ...overrides,
  };
}

export function replyRow(): Record<string, unknown> {
  return {
    review_id: FIXTURE.review1,
    organization_id: FIXTURE.orgA,
    body: 'Thanks for visiting',
    replied_by: FIXTURE.other,
    replied_at: '2026-04-02T09:00:00+00:00',
    edited_by: null,
    edited_at: null,
    version: 1,
  };
}

export function publicRow(): Record<string, unknown> {
  return {
    id: FIXTURE.review1,
    organization_id: FIXTURE.orgA,
    subject_type: 'business',
    subject_id: FIXTURE.orgA,
    rating: 4,
    title: 'Lovely chai',
    body: null,
    photo_file_ids: [],
    verified_purchase: true,
    status: 'visible',
    author_name: 'Priya M.',
    posted_at: '2026-04-01T09:00:00.123+00:00',
    edited_at: null,
    helpful_count: 0,
    reply: { body: 'Thanks', replied_at: '2026-04-02T09:00:00+00:00', edited_at: null },
    viewer_is_author: false,
    viewer_has_voted: false,
  };
}

export function recordRow(): Record<string, unknown> {
  return { review: reviewRow(), reply: replyRow(), author_name: 'Priya M.' };
}

describe('row mapping', () => {
  it('maps a review row to domain props, trimming microseconds', () => {
    const parsed = parseRow(ReviewRowSchema, reviewRow());
    if (!parsed.ok) throw new Error(parsed.error.toString());
    const props = toReviewProps(parsed.value);
    expect(props).toMatchObject({
      id: FIXTURE.review1,
      subjectType: 'business',
      rating: 4,
      photoFileIds: [FIXTURE.photo1],
      helpfulCount: 2,
      version: 2,
      postedAt: new Date('2026-04-01T09:00:00.123Z'),
      editedAt: new Date('2026-04-05T10:00:00.654Z'),
    });
    expect(props.editHistory).toEqual([
      {
        rating: 5,
        title: null,
        body: 'First take',
        photoFileIds: [],
        replacedAt: new Date('2026-04-05T10:00:00.654Z'),
      },
    ]);
  });

  it('refuses rows that break the schema', () => {
    for (const bad of [
      reviewRow({ rating: 6 }),
      reviewRow({ status: 'deleted' }),
      reviewRow({ created_at: 'yesterday' }),
      reviewRow({ edit_history: [{ rating: 1 }] }),
    ]) {
      const parsed = parseRow(ReviewRowSchema, bad);
      expect(!parsed.ok && parsed.error.code).toBe('ROW_SHAPE_INVALID');
    }
  });

  it('maps aggregates whether the average arrives as a number or a string', () => {
    const base = {
      subject_type: 'business',
      subject_id: FIXTURE.orgA,
      organization_id: FIXTURE.orgA,
      review_count: 2,
      histogram: { '4': 1, '5': 1 },
      updated_at: '2026-04-01T09:00:00+00:00',
    };
    for (const average of [4.5, '4.50']) {
      const parsed = AggregateRowSchema.parse({ ...base, average });
      expect(toAggregate(parsed)).toMatchObject({
        count: 2,
        averageHundredths: 450,
        histogram: { 4: 1, 5: 1, 1: 0 },
      });
    }
    expect(
      toAggregate(
        AggregateRowSchema.parse({ ...base, review_count: 0, average: null, histogram: {} }),
      ),
    ).toMatchObject({
      count: 0,
      averageHundredths: null,
    });
  });

  it('maps the public projection and full records', () => {
    expect(toPublicView(PublicReviewRowSchema.parse(publicRow()))).toMatchObject({
      authorName: 'Priya M.',
      verifiedPurchase: true,
      reply: { body: 'Thanks', repliedAt: new Date('2026-04-02T09:00:00Z'), editedAt: null },
    });
    const record = toRecord(ReviewRecordRowSchema.parse(recordRow()));
    expect(record.reply).toMatchObject({ body: 'Thanks for visiting', repliedBy: FIXTURE.other });
    expect(record.review.id).toBe(FIXTURE.review1);
    expect(toRecord(ReviewRecordRowSchema.parse({ ...recordRow(), reply: null })).reply).toBeNull();
  });
});

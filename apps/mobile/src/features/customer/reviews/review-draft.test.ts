import { MAX_REVIEW_PHOTOS } from '../data/reviews';
import { ORG_A } from '../testing/fixtures';
import { addPhotos, toPostReview } from './review-draft';

const subject = { subjectType: 'business' as const, subjectId: ORG_A, organizationId: ORG_A };
const photo = (n: number) => ({ uri: `file:///photo-${n}.jpg`, mimeType: 'image/jpeg', fileName: null });

describe('review drafts', () => {
  it('needs a whole star rating and trims optional text to null', () => {
    expect(toPostReview(subject, { rating: 0, title: '', body: '', photos: [] }, null)).toEqual({
      ok: false,
      problem: 'ratingRequired',
    });
    expect(toPostReview(subject, { rating: 4.5, title: '', body: '', photos: [] }, null)).toMatchObject(
      { ok: false },
    );
    expect(
      toPostReview(subject, { rating: 5, title: '  ', body: ' Great chai ', photos: [] }, ORG_A),
    ).toEqual({
      ok: true,
      value: { ...subject, rating: 5, title: null, body: 'Great chai', photos: [], invoiceId: ORG_A },
    });
  });

  it('caps text lengths', () => {
    expect(
      toPostReview(subject, { rating: 3, title: 'x'.repeat(121), body: '', photos: [] }, null),
    ).toEqual({ ok: false, problem: 'titleTooLong' });
    expect(
      toPostReview(subject, { rating: 3, title: '', body: 'x'.repeat(2001), photos: [] }, null),
    ).toEqual({ ok: false, problem: 'bodyTooLong' });
  });

  it('adds picked photos up to five, skipping duplicates', () => {
    const first = addPhotos([], [photo(1), photo(2), photo(1)]);
    expect(first.map((item) => item.uri)).toEqual(['file:///photo-1.jpg', 'file:///photo-2.jpg']);
    const full = addPhotos(first, [photo(3), photo(4), photo(5), photo(6), photo(7)]);
    expect(full).toHaveLength(MAX_REVIEW_PHOTOS);
    expect(full.at(-1)?.uri).toBe('file:///photo-5.jpg');
  });
});

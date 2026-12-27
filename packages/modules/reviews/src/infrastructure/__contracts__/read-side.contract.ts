import { expect, it } from 'vitest';
import { type BundleFactory, postedBy, stored } from './fixtures';

/**
 * Liskov check for the read side: `RatingAggregateRepository` follows the visible reviews (the
 * trigger in SQL, the store in memory) and `ReviewReadModel` lists them masked, ordered and paged.
 */
export function readSideContract(factory: BundleFactory): void {
  it('keeps the aggregate equal to the visible reviews of the subject', async () => {
    const bundle = await factory();
    const first = await stored(bundle, postedBy(bundle, bundle.author, 5));
    await stored(bundle, postedBy(bundle, bundle.otherAuthor, 2));
    const both = await bundle.aggregates.get(bundle.subject);
    expect(both.ok && both.value).toMatchObject({
      organizationId: bundle.organizationId,
      count: 2,
      averageHundredths: 350,
      histogram: { 1: 0, 2: 1, 3: 0, 4: 0, 5: 1 },
    });
    first.moderate('hidden', null, bundle.manager, bundle.now);
    await bundle.reviews.saveModeration(first);
    const one = await bundle.aggregates.get(bundle.subject);
    expect(one.ok && one.value).toMatchObject({ count: 1, averageHundredths: 200 });
    const listed = await bundle.aggregates.list(bundle.subject.subjectType, [
      bundle.subject.subjectId,
      bundle.otherSubject.subjectId,
    ]);
    expect(listed.ok && listed.value.map((a) => a.subjectId)).toEqual([bundle.subject.subjectId]);
  });

  it('lists published reviews with masked names, in order, after the cursor', async () => {
    const bundle = await factory();
    const later = new Date(bundle.now.getTime() + 1000);
    const older = await stored(bundle, postedBy(bundle, bundle.author, 5));
    const newer = await stored(
      bundle,
      postedBy(bundle, bundle.otherAuthor, 1, bundle.subject, null, later),
    );
    const page = await bundle.readModel.listForSubject(
      { subject: bundle.subject, sort: 'recent', cursor: null, limit: 10 },
      null,
    );
    expect(page.ok && page.value.map((v) => [v.id, v.authorName, v.viewerIsAuthor])).toEqual([
      [newer.id, 'Rahul S.', false],
      [older.id, 'Priya M.', false],
    ]);
    const after = await bundle.readModel.listForSubject(
      {
        subject: bundle.subject,
        sort: 'highest',
        cursor: {
          sort: 'highest',
          id: older.id,
          postedAt: bundle.now,
          rating: 5,
          helpfulCount: null,
        },
        limit: 10,
      },
      bundle.author,
    );
    expect(after.ok && after.value.map((v) => v.id)).toEqual([newer.id]);
  });

  it("shows a hidden review to its author only, and lists the author's and the business's records", async () => {
    const bundle = await factory();
    const review = await stored(bundle, postedBy(bundle, bundle.author, 3));
    review.moderate('hidden', 'check', bundle.manager, bundle.now);
    await bundle.reviews.saveModeration(review);
    expect(await bundle.readModel.getForViewer(review.id, bundle.otherAuthor)).toEqual({
      ok: true,
      value: null,
    });
    const own = await bundle.readModel.getForViewer(review.id, bundle.author);
    expect(own.ok && own.value).toMatchObject({ status: 'hidden', viewerIsAuthor: true });
    const mine = await bundle.readModel.listByAuthor(bundle.author, { cursor: null, limit: 10 });
    expect(mine.ok && mine.value.map((r) => [r.review.id, r.authorName])).toEqual([
      [review.id, 'Priya M.'],
    ]);
    const live = await bundle.readModel.findByAuthorAndSubject(bundle.author, bundle.subject);
    expect(live.ok && live.value?.review.status).toBe('hidden');
    const business = await bundle.readModel.listForOrganization(bundle.organizationId, {
      status: 'hidden',
      subjectType: null,
      subjectId: null,
      cursor: null,
      limit: 10,
    });
    expect(business.ok && business.value.map((r) => r.review.id)).toEqual([review.id]);
  });
}

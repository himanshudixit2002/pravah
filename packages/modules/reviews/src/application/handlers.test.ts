import { CustomerMerged, ReviewModerated } from '@pravah/events';
import { describe, expect, it } from 'vitest';
import { createReviewsTestKit } from '../infrastructure/test-kit';

async function setup() {
  const kit = createReviewsTestKit();
  kit.subscribe(kit.module.handlers);
  const business = kit.seedBusiness();
  const author = kit.newReviewer();
  const review = await kit.post(author, {
    subjectType: 'business',
    subjectId: business.organizationId,
    rating: 1,
  });
  let n = 0;
  const moderated = (
    action: 'approved' | 'hidden' | 'removed',
    organizationId: string = business.organizationId,
  ) => {
    n += 1;
    return ReviewModerated.create(
      {
        organizationId,
        reviewId: review.id,
        action,
        reason: `note ${n}`,
        moderatedBy: business.ownerId,
      },
      {
        id: `0000abcd-0000-4000-8000-${n.toString().padStart(12, '0')}`,
        occurredAt: kit.clock.now(),
        organizationId,
      },
    );
  };
  return { kit, business, author, review, moderated };
}

describe('reviews.applyModeration (ReviewModerated)', () => {
  it('hides, restores and removes the review and keeps the aggregate in step', async () => {
    const { kit, business, review, moderated } = await setup();
    kit.bus.clear();
    await kit.bus.publish([moderated('hidden')]);
    expect(kit.store.reviews.get(review.id)).toMatchObject({
      status: 'hidden',
      moderationReason: 'note 1',
    });
    expect(kit.bus.ofName('RatingAggregateChanged').at(-1)?.payload).toMatchObject({ count: 0 });
    await kit.bus.publish([moderated('approved')]);
    expect(kit.store.reviews.get(review.id)?.status).toBe('visible');
    await kit.bus.publish([moderated('removed')]);
    expect(kit.store.reviews.get(review.id)).toMatchObject({
      status: 'removed',
      removedReason: 'moderation',
    });
    const aggregate = await kit.module.queries.getAggregate.execute({
      subjectType: 'business',
      subjectId: business.organizationId,
    });
    expect(aggregate.ok && aggregate.value.count).toBe(0);
    expect(kit.bus.reports.every((r) => r.allSucceeded)).toBe(true);
  });

  it('is idempotent and never resurrects a removed review', async () => {
    const { kit, review, moderated } = await setup();
    const removal = moderated('removed');
    await kit.bus.publish([removal]);
    await kit.bus.publish([removal]);
    expect(kit.bus.reports.at(-1)?.outcomes).toEqual([
      { handlerName: 'reviews.applyModeration', status: 'skipped_duplicate' },
    ]);
    const version = kit.store.reviews.get(review.id)?.version;
    await kit.bus.publish([moderated('approved')]);
    expect(kit.store.reviews.get(review.id)).toMatchObject({ status: 'removed', version });
  });

  it('skips unknown reviews and decisions about another organization, with a warning', async () => {
    const { kit, review, moderated } = await setup();
    const other = kit.seedBusiness();
    await kit.bus.publish([moderated('hidden', other.organizationId)]);
    expect(kit.store.reviews.get(review.id)?.status).toBe('visible');
    expect(kit.bus.reports.at(-1)?.allSucceeded).toBe(true);
    expect(
      kit.logger.records.some((r) => r.level === 'warn' && r.fields.reviewId === review.id),
    ).toBe(true);
  });
});

describe('reviews.foldMergedCustomers (CustomerMerged)', () => {
  it("points the losers' reviews at the survivor, only in that organization, idempotently", async () => {
    const kit = createReviewsTestKit();
    kit.subscribe(kit.module.handlers);
    const shop = kit.seedBusiness();
    const otherShop = kit.seedBusiness();
    const ravi = kit.newReviewer('Ravi Kumar');
    const loser = kit.linkCustomer(shop.organizationId, ravi);
    const elsewhere = kit.linkCustomer(otherShop.organizationId, ravi);
    const atShop = await kit.post(ravi, {
      subjectType: 'business',
      subjectId: shop.organizationId,
      rating: 4,
    });
    const atOther = await kit.post(ravi, {
      subjectType: 'business',
      subjectId: otherShop.organizationId,
      rating: 4,
    });
    const survivor = kit.linkCustomer(shop.organizationId, null);
    const merged = (id: string, losers: string[]) =>
      CustomerMerged.create(
        {
          organizationId: shop.organizationId,
          survivorCustomerId: survivor,
          mergedCustomerIds: losers,
        },
        { id, occurredAt: kit.clock.now(), organizationId: shop.organizationId },
      );
    await kit.bus.publish([merged('0000abcd-0000-4000-8000-0000000000a1', [loser, elsewhere])]);
    expect(kit.store.reviews.get(atShop.id)?.customerId).toBe(survivor);
    expect(kit.store.reviews.get(atOther.id)?.customerId).toBe(elsewhere);
    await kit.bus.publish([merged('0000abcd-0000-4000-8000-0000000000a2', [loser])]);
    expect(kit.store.reviews.get(atShop.id)?.customerId).toBe(survivor);
    expect(kit.bus.reports.every((r) => r.allSucceeded)).toBe(true);
  });
});

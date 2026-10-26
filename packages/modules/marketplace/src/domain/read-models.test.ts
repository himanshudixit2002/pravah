import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  LAUNCH_CATEGORIES,
  categoryTrail,
  childrenOf,
  expandCategory,
  findCategory,
} from './category-taxonomy';
import {
  compareByEnding,
  compareByTrending,
  isLive,
  offerFromActivation,
  summarizeTemplate,
} from './live-offer';
import { priceVariant, toPublicProduct } from './public-product';
import { businessDocument, documentPath, offerDocument, productDocument } from './search-document';
import { FIXTURE_NOW, PUNE, aSnapshot, anEntry, anOffer } from './testing/fixtures';
import { compareNewestFirst, tickerEntry } from './winner-ticker';

const NO_RATING = { average: 0, count: 0 };

describe('public products', () => {
  it('shows the cheapest variant price and its MRP, default first on a tie', () => {
    const snapshot = aSnapshot({
      variants: [
        {
          id: 'a',
          name: 'Large',
          options: { Size: 'L' },
          price: Money.of(3000, 'INR'),
          mrp: null,
          isDefault: true,
        },
        {
          id: 'b',
          name: 'Small',
          options: { Size: 'S' },
          price: Money.of(1500, 'INR'),
          mrp: Money.of(1800, 'INR'),
          isDefault: false,
        },
        {
          id: 'c',
          name: 'Tiny',
          options: { Size: 'XS' },
          price: Money.of(1500, 'INR'),
          mrp: null,
          isDefault: false,
        },
      ],
    });
    const product = toPublicProduct(snapshot, { average: 4.2, count: 9 }, FIXTURE_NOW);
    expect(product?.price.equals(Money.of(1500, 'INR'))).toBe(true);
    expect(product?.mrp?.equals(Money.of(1800, 'INR'))).toBe(true);
    expect([product?.ratingAverage, product?.ratingCount]).toEqual([4.2, 9]);
    expect(priceVariant([])).toBeNull();
  });

  it('is never public when unpublished or without a variant', () => {
    expect(toPublicProduct(aSnapshot({ isPublished: false }), NO_RATING, FIXTURE_NOW)).toBeNull();
    expect(toPublicProduct(aSnapshot({ variants: [] }), NO_RATING, FIXTURE_NOW)).toBeNull();
  });
});

describe('live offers', () => {
  it('mirrors an activation and keeps trending counts across re-activation', () => {
    const offer = offerFromActivation(
      {
        organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        campaignId: '90000000-0000-4000-8000-000000000009',
        name: '  Diwali dhamaka ',
        templateKey: 'festival',
        startsAt: '2026-10-20T00:00:00.000Z',
        endsAt: null,
      },
      anOffer({ recentGrants: 7 }),
      FIXTURE_NOW,
    );
    expect(offer).toMatchObject({
      title: 'Diwali dhamaka',
      summary: 'Festival',
      type: 'festival',
      isActive: true,
      recentGrants: 7,
    });
    expect(summarizeTemplate('tiered_spend')).toBe('Tiered spend');
    expect(summarizeTemplate(null)).toBeNull();
  });

  it('is live between start and end while active', () => {
    expect(isLive(anOffer(), FIXTURE_NOW)).toBe(true);
    expect(isLive(anOffer({ isActive: false }), FIXTURE_NOW)).toBe(false);
    expect(isLive(anOffer({ startsAt: new Date('2026-11-01T00:00:00.000Z') }), FIXTURE_NOW)).toBe(
      false,
    );
    expect(isLive(anOffer({ endsAt: FIXTURE_NOW }), FIXTURE_NOW)).toBe(false);
    expect(isLive(anOffer({ endsAt: null }), FIXTURE_NOW)).toBe(true);
  });

  it('orders by soonest end and by recent grants', () => {
    const soon = anOffer({ endsAt: new Date('2026-10-27T00:00:00.000Z') });
    const open = anOffer({ endsAt: null });
    expect([open, soon].sort(compareByEnding)[0]).toBe(soon);
    const hot = anOffer({ recentGrants: 40 });
    const cold = anOffer({ recentGrants: 2 });
    expect([cold, hot].sort(compareByTrending)[0]).toBe(hot);
  });
});

describe('winner ticker', () => {
  it('stores only the masked name and orders newest first', () => {
    const entry = tickerEntry(
      {
        organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        drawId: 'd1',
        winnerId: 'w1',
        prizeName: ' Gold coin ',
      },
      'Rahul Sharma',
      FIXTURE_NOW,
    );
    expect(entry.maskedName).toBe('Rahul S.');
    expect(entry.prizeName).toBe('Gold coin');
    expect(
      tickerEntry(
        { organizationId: 'o', drawId: 'd', winnerId: 'w', prizeName: '' },
        null,
        FIXTURE_NOW,
      ),
    ).toMatchObject({
      maskedName: 'Customer',
      prizeName: 'Prize',
    });
    const older = {
      ...entry,
      winnerId: 'w0' as typeof entry.winnerId,
      announcedAt: new Date('2026-10-01T00:00:00.000Z'),
    };
    expect([older, entry].sort(compareNewestFirst)[0]).toBe(entry);
  });
});

describe('search documents', () => {
  it('builds business, product and offer documents with the business location', () => {
    const entry = anEntry();
    const business = businessDocument(entry, 'Masala chai since 1998', FIXTURE_NOW);
    expect(business).toMatchObject({
      kind: 'business',
      title: 'Chai Point',
      slug: 'chai-point',
      location: PUNE,
    });
    expect(business.tags).toEqual(['cafe', 'food_beverage', 'pune']);
    const product = toPublicProduct(aSnapshot(), NO_RATING, FIXTURE_NOW);
    if (product === null) throw new Error('fixture must be public');
    const productDoc = productDocument(product, entry, FIXTURE_NOW);
    expect(productDoc).toMatchObject({
      kind: 'product',
      title: 'Masala Chai',
      slug: 'masala-chai',
      categoryKey: 'cafe',
    });
    const offerDoc = offerDocument(anOffer(), entry, FIXTURE_NOW);
    expect(offerDoc).toMatchObject({ kind: 'offer', categoryKey: 'cafe', tags: ['tiered spend'] });
    expect(documentPath('business', 'chai-point', 'chai-point')).toBe('/b/chai-point');
    expect(documentPath('product', 'chai-point', 'masala-chai')).toBe(
      '/b/chai-point/p/masala-chai',
    );
    expect(documentPath('offer', 'chai-point', 'c1')).toBe('/b/chai-point/offers/c1');
  });
});

describe('category taxonomy (ADR-0001)', () => {
  it('expands a category to its descendants and walks the trail', () => {
    expect(expandCategory(LAUNCH_CATEGORIES, 'food_beverage')).toEqual([
      'food_beverage',
      'cafe',
      'restaurant',
      'bakery',
      'sweets',
    ]);
    expect(expandCategory(LAUNCH_CATEGORIES, 'cafe')).toEqual(['cafe']);
    expect(categoryTrail(LAUNCH_CATEGORIES, 'cafe').map((n) => n.key)).toEqual([
      'food_beverage',
      'cafe',
    ]);
    expect(childrenOf(LAUNCH_CATEGORIES, null).map((n) => n.key)).toEqual([
      'retail',
      'food_beverage',
      'services',
    ]);
    expect(findCategory(LAUNCH_CATEGORIES, 'salon_spa')?.name.hi).toBe('सैलून और स्पा');
    expect(findCategory(LAUNCH_CATEGORIES, 'nope')).toBeNull();
    expect(categoryTrail(LAUNCH_CATEGORIES, 'nope')).toEqual([]);
  });
});

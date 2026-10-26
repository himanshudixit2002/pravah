import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { LAUNCH_CATEGORIES } from './category-taxonomy';
import {
  absoluteUrl,
  breadcrumbListJsonLd,
  businessTypeFor,
  localBusinessJsonLd,
  offerJsonLd,
  openingHoursSpecification,
  productJsonLd,
  reviewJsonLd,
  serializeJsonLd,
} from './json-ld';
import { offerOgImage, productOgImage, storefrontOgImage, type OgBusiness } from './og-image';
import {
  businessSitemapEntries,
  categorySitemapEntries,
  offerSitemapEntry,
  productSitemapEntry,
  staticSitemapEntries,
} from './sitemap';

const SITE = 'https://pravah.example';

describe('JSON-LD builders', () => {
  it('builds a LocalBusiness with address, geo, hours, rating and links', () => {
    const doc = localBusinessJsonLd({
      name: 'Chai Point',
      url: `${SITE}/b/chai-point`,
      description: 'Masala chai',
      logoUrl: `${SITE}/logo.png`,
      imageUrls: [`${SITE}/cover.png`],
      telephone: '+919876543210',
      email: null,
      address: {
        streetAddress: 'MG Road',
        addressLocality: 'Pune',
        addressRegion: 'Maharashtra',
        postalCode: '411001',
        addressCountry: 'IN',
      },
      geo: { latitude: 18.52, longitude: 73.85 },
      openingHours: {
        mon: [{ open: '09:00', close: '24:00' }],
        sat: [{ open: '18:00', close: '02:00' }],
      },
      rating: { average: 4.5, count: 12 },
      sameAs: ['https://instagram.com/chaipoint'],
      categoryKey: 'cafe',
    });
    expect(doc).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'CafeOrCoffeeShop',
      '@id': `${SITE}/b/chai-point#business`,
      address: { '@type': 'PostalAddress', addressLocality: 'Pune', addressCountry: 'IN' },
      geo: { '@type': 'GeoCoordinates', latitude: 18.52 },
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: 4.5,
        reviewCount: 12,
        bestRating: 5,
      },
      sameAs: ['https://instagram.com/chaipoint'],
    });
    expect(doc).not.toHaveProperty('email');
    expect(openingHoursSpecification({ mon: [{ open: '09:00', close: '24:00' }] })).toEqual([
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: 'https://schema.org/Monday',
        opens: '09:00',
        closes: '23:59',
      },
    ]);
  });

  it('omits the rating without reviews and falls back to LocalBusiness', () => {
    const doc = localBusinessJsonLd({
      name: 'X',
      url: `${SITE}/b/x`,
      rating: { average: 0, count: 0 },
    });
    expect(doc).not.toHaveProperty('aggregateRating');
    expect(doc['@type']).toBe('LocalBusiness');
    expect(businessTypeFor('pharmacy')).toBe('Pharmacy');
    expect(businessTypeFor(null)).toBe('LocalBusiness');
  });

  it('builds Product with an embedded Offer in major units', () => {
    const doc = productJsonLd({
      name: 'Masala Chai',
      url: `${SITE}/b/chai-point/p/masala-chai`,
      imageUrls: [`${SITE}/chai.png`],
      brandName: 'Chai Point',
      offer: {
        url: `${SITE}/b/chai-point/p/masala-chai`,
        price: Money.of(12050, 'INR'),
        seller: { name: 'Chai Point', url: `${SITE}/b/chai-point` },
      },
      rating: { average: 4.8, count: 3 },
    });
    expect(doc).toMatchObject({
      '@type': 'Product',
      brand: { '@type': 'Brand', name: 'Chai Point' },
      offers: {
        '@type': 'Offer',
        price: '120.50',
        priceCurrency: 'INR',
        availability: 'https://schema.org/InStock',
        seller: { '@type': 'Organization', name: 'Chai Point' },
      },
    });
    expect(doc.offers).not.toHaveProperty('@context');
  });

  it('builds a promotional Offer without a price, with validity dates', () => {
    const doc = offerJsonLd({
      url: `${SITE}/b/chai-point/offers/c1`,
      name: 'Spend and win',
      validFrom: new Date('2026-10-20T00:00:00.000Z'),
      validThrough: new Date('2026-11-20T18:30:00.000Z'),
    });
    expect(doc).toMatchObject({
      '@context': 'https://schema.org',
      name: 'Spend and win',
      priceValidUntil: '2026-11-20',
    });
    expect(doc).not.toHaveProperty('price');
  });

  it('builds a Review with a clamped rating and a BreadcrumbList with positions', () => {
    const review = reviewJsonLd({
      authorName: 'Priya M.',
      rating: 7,
      body: 'Lovely',
      datePublished: new Date('2026-10-01T10:00:00.000Z'),
      itemReviewed: { type: 'LocalBusiness', name: 'Chai Point' },
    });
    expect(review).toMatchObject({
      '@type': 'Review',
      author: { '@type': 'Person', name: 'Priya M.' },
      reviewRating: { ratingValue: 5 },
      datePublished: '2026-10-01',
    });
    expect(
      breadcrumbListJsonLd([
        { name: 'Home', url: SITE },
        { name: 'Cafés', url: `${SITE}/c/cafe` },
      ]),
    ).toEqual({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE },
        { '@type': 'ListItem', position: 2, name: 'Cafés', item: `${SITE}/c/cafe` },
      ],
    });
  });

  it('serialises safely for an inline script tag', () => {
    const text = serializeJsonLd({ name: '</script><script>alert(1)</script> & co' });
    expect(text).not.toContain('<');
    expect(text).not.toContain('>');
    expect(JSON.parse(text)).toEqual({ name: '</script><script>alert(1)</script> & co' });
    expect(absoluteUrl(`${SITE}/`, '/b/x')).toBe(`${SITE}/b/x`);
  });
});

describe('sitemap entries', () => {
  it('covers static routes, categories, storefronts, products and offers', () => {
    expect(staticSitemapEntries().map((e) => e.path)).toEqual([
      '/',
      '/businesses',
      '/winners',
      '/pricing',
    ]);
    const categories = categorySitemapEntries(LAUNCH_CATEGORIES);
    expect(categories).toHaveLength(LAUNCH_CATEGORIES.length);
    expect(categories[0]).toMatchObject({ path: '/c/retail', priority: 0.8 });
    const at = new Date('2026-10-01T00:00:00.000Z');
    expect(businessSitemapEntries('chai-point', at).map((e) => e.path)).toEqual([
      '/b/chai-point',
      '/b/chai-point/winners',
    ]);
    expect(productSitemapEntry('chai-point', 'masala-chai', at)).toMatchObject({
      path: '/b/chai-point/p/masala-chai',
      lastModified: at,
    });
    expect(offerSitemapEntry('chai-point', 'c1', at).path).toBe('/b/chai-point/offers/c1');
  });
});

describe('Open Graph image data', () => {
  const business: OgBusiness = {
    displayName: 'Chai Point',
    tagline: null,
    city: 'Pune',
    isVerified: true,
    ratingAverage: 4.46,
    ratingCount: 31,
    hasLiveOffers: true,
    themePreset: 'festive',
    brandColor: '#aa5500',
  };
  const urls = { imageUrl: `${SITE}/cover.png`, logoUrl: null };

  it('draws badges for a storefront', () => {
    const og = storefrontOgImage(business, urls);
    expect(og).toMatchObject({
      kind: 'storefront',
      title: 'Chai Point',
      subtitle: 'Pune',
      themePreset: 'festive',
    });
    expect(og.badges).toEqual([
      { kind: 'verified' },
      { kind: 'rating', average: '4.5', count: 31 },
      { kind: 'offers' },
    ]);
  });

  it('shows price with MRP for products and the end time for offers', () => {
    const product = productOgImage(
      business,
      {
        name: 'Masala Chai',
        price: Money.of(2000, 'INR'),
        mrp: Money.of(2500, 'INR'),
        ratingAverage: 0,
        ratingCount: 0,
      },
      urls,
    );
    expect(product.badges).toEqual([{ kind: 'price', price: '₹20', mrp: '₹25' }]);
    const offer = offerOgImage(
      business,
      { title: 'x'.repeat(100), summary: null, endsAt: new Date('2026-11-20T00:00:00.000Z') },
      urls,
    );
    expect(offer.title).toHaveLength(80);
    expect(offer.title.endsWith('…')).toBe(true);
    expect(offer.badges).toEqual([{ kind: 'ends', endsAt: '2026-11-20T00:00:00.000Z' }]);
    expect(offer.subtitle).toBe('Chai Point');
  });
});

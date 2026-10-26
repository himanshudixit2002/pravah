import { describe, expect, it } from 'vitest';
import { effectiveTheme, isListed } from './directory-entry';
import {
  NO_FILTERS,
  compareByKey,
  decodeKeysetCursor,
  distanceFrom,
  encodeKeysetCursor,
  isAfterCursor,
  matchesFilters,
  resolveSort,
  sortKeyOf,
} from './directory-query';
import { recomputeRating } from './rating';
import { Storefront } from './storefront';
import { FIXTURE_NOW, MUMBAI, ORG_A, PUNE, aBranch, aProfile, anEntry } from './testing/fixtures';

function storefront(patch: Parameters<Storefront['update']>[0]) {
  const s = Storefront.initial(ORG_A, FIXTURE_NOW);
  const updated = s.update(patch, FIXTURE_NOW);
  if (!updated.ok) throw new Error(updated.error.toString());
  return s.props;
}

describe('buildDirectoryEntry', () => {
  it('takes city, location and hours from the primary branch', () => {
    const entry = anEntry({
      branches: [
        aBranch({
          id: 'b2',
          name: 'Annex',
          isDefault: false,
          latitude: MUMBAI.latitude,
          longitude: MUMBAI.longitude,
        }),
        aBranch(),
        aBranch({ id: 'b3', name: 'Closed', isDefault: false, isActive: false }),
      ],
    });
    expect(entry.city).toBe('Pune');
    expect(entry.location).toEqual(PUNE);
    expect(entry.locations.map((l) => [l.name, l.isPrimary])).toEqual([
      ['Main', true],
      ['Annex', false],
    ]);
    expect(entry.hours).toEqual({ mon: [{ open: '09:00', close: '21:00' }] });
    expect(entry.primaryCategory).toBe('cafe');
    expect(entry.isListed).toBe(true);
    expect(entry.themePreset).toBe('calm');
  });

  it('prefers storefront hours, holidays, contact and links over the profile', () => {
    const settings = storefront({
      hours: { sat: [{ open: '18:00', close: '02:00' }] },
      holidays: [{ date: '2026-11-08', label: 'Diwali' }],
      hero: { title: null, subtitle: 'Best chai in Pune', imageFileId: null, ctaLabel: null },
      contact: {
        phone: null,
        whatsapp: '+919800000000',
        email: null,
        website: null,
        showCall: false,
        showWhatsapp: true,
        showDirections: true,
      },
      social: { youtube: 'https://youtube.com/@chaipoint' },
      themePreset: 'festive',
    });
    const entry = anEntry(
      {},
      { storefront: settings, plan: { priority: true, customTheme: true } },
    );
    expect(entry.hours).toEqual({ sat: [{ open: '18:00', close: '02:00' }] });
    expect(entry.holidays).toEqual(['2026-11-08']);
    expect(entry.tagline).toBe('Best chai in Pune');
    expect(entry.contact).toMatchObject({
      phone: '+919876543210',
      whatsapp: '+919800000000',
      showCall: false,
    });
    expect(entry.social).toEqual({
      instagram: 'https://instagram.com/chaipoint',
      youtube: 'https://youtube.com/@chaipoint',
    });
    expect(entry.themePreset).toBe('festive');
    expect(entry.priorityRank).toBe(1);
  });

  it('renders the default preset when the plan has no custom theme', () => {
    const settings = storefront({ themePreset: 'bold' });
    expect(effectiveTheme(settings, false)).toBe('calm');
    expect(anEntry({}, { storefront: settings }).themePreset).toBe('calm');
  });

  it('lists only active, live businesses with a published storefront', () => {
    expect(isListed(aProfile(), null)).toBe(true);
    expect(isListed(aProfile({ status: 'onboarding' }), null)).toBe(false);
    expect(isListed(aProfile({ status: 'suspended' }), null)).toBe(false);
    expect(isListed(aProfile({ isDeleted: true }), null)).toBe(false);
    expect(isListed(aProfile(), storefront({ isPublished: false }))).toBe(false);
  });

  it('keeps an earlier verification and carries ratings', () => {
    expect(anEntry({}, { alreadyVerified: true }).isVerified).toBe(true);
    expect(anEntry({ verified: true }).isVerified).toBe(true);
    const rated = anEntry({}, { rating: recomputeRating([5, 4]) });
    expect([rated.ratingAverage, rated.ratingCount]).toEqual([4.5, 2]);
  });
});

describe('directory filters', () => {
  const entry = anEntry({}, { hasLiveOffers: true, rating: recomputeRating([4]) });

  it('matches category, city, verified, offers, rating and radius', () => {
    expect(matchesFilters(entry, NO_FILTERS, FIXTURE_NOW)).toBe(true);
    expect(
      matchesFilters(entry, { ...NO_FILTERS, categories: ['bakery', 'cafe'] }, FIXTURE_NOW),
    ).toBe(true);
    expect(matchesFilters(entry, { ...NO_FILTERS, categories: ['pharmacy'] }, FIXTURE_NOW)).toBe(
      false,
    );
    expect(matchesFilters(entry, { ...NO_FILTERS, city: 'PUNE' }, FIXTURE_NOW)).toBe(true);
    expect(matchesFilters(entry, { ...NO_FILTERS, city: 'Mumbai' }, FIXTURE_NOW)).toBe(false);
    expect(matchesFilters(entry, { ...NO_FILTERS, verified: true }, FIXTURE_NOW)).toBe(false);
    expect(matchesFilters(entry, { ...NO_FILTERS, hasOffers: true }, FIXTURE_NOW)).toBe(true);
    expect(matchesFilters(entry, { ...NO_FILTERS, minRating: 4.5 }, FIXTURE_NOW)).toBe(false);
    const near = { point: MUMBAI, radiusKm: 50 };
    expect(matchesFilters(entry, { ...NO_FILTERS, near }, FIXTURE_NOW)).toBe(false);
    expect(
      matchesFilters(entry, { ...NO_FILTERS, near: { ...near, radiusKm: 150 } }, FIXTURE_NOW),
    ).toBe(true);
    expect(distanceFrom(entry, near)).toBeGreaterThan(110);
  });

  it('checks open-now in the business zone and never matches unlisted rows', () => {
    // Monday 10:00 IST is 04:30Z; the fixture opens 09:00-21:00 on Mondays
    const mondayMorning = new Date('2026-10-26T04:30:00.000Z');
    expect(matchesFilters(entry, { ...NO_FILTERS, openNow: true }, mondayMorning)).toBe(true);
    const sunday = new Date('2026-10-25T06:00:00.000Z');
    expect(matchesFilters(entry, { ...NO_FILTERS, openNow: true }, sunday)).toBe(false);
    const hidden = anEntry({ status: 'suspended' });
    expect(matchesFilters(hidden, NO_FILTERS, FIXTURE_NOW)).toBe(false);
  });
});

describe('sorting and keyset cursors', () => {
  it('resolves the effective sort', () => {
    expect(resolveSort(null, true, null)).toEqual({ ok: true, value: 'relevance' });
    expect(resolveSort(null, false, null)).toEqual({ ok: true, value: 'featured' });
    expect(resolveSort(null, false, { point: PUNE, radiusKm: null })).toEqual({
      ok: true,
      value: 'distance',
    });
    expect(resolveSort('relevance', false, null)).toEqual({ ok: true, value: 'featured' });
    const noPoint = resolveSort('distance', false, null);
    expect(!noPoint.ok && noPoint.error.code).toBe('MARKETPLACE_LOCATION_REQUIRED');
  });

  it('builds sort keys and orders rows in each direction with the id tiebreaker', () => {
    const a = anEntry({ displayName: 'Apple Store' }, { isFeatured: true });
    const b = anEntry({
      displayName: 'banana bar',
      organizationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' as typeof ORG_A,
    });
    expect(sortKeyOf('featured', a, null, 0).n).toBe(100_000);
    expect(sortKeyOf('name', b, null, 0)).toEqual({ n: null, t: 'banana bar' });
    expect(sortKeyOf('newest', a, null, 0).n).toBe(a.joinedAt.getTime());
    const rowA = { key: sortKeyOf('featured', a, null, 0), id: a.organizationId };
    const rowB = { key: sortKeyOf('featured', b, null, 0), id: b.organizationId };
    expect(compareByKey('featured', rowA, rowB)).toBeLessThan(0);
    const byName = [rowB, rowA].map((r, i) => ({
      ...r,
      key: sortKeyOf('name', [b, a][i] ?? a, null, 0),
    }));
    expect(compareByKey('name', byName[1] ?? rowA, byName[0] ?? rowB)).toBeLessThan(0);
    const near = { key: { n: 1.5, t: null }, id: 'z' };
    const far = { key: { n: 9, t: null }, id: 'a' };
    expect(compareByKey('distance', near, far)).toBeLessThan(0);
    const tieA = { key: { n: 5, t: null }, id: 'a' };
    const tieB = { key: { n: 5, t: null }, id: 'b' };
    expect(compareByKey('rating', tieA, tieB)).toBeLessThan(0);
  });

  it('round-trips cursors and pages strictly after them', () => {
    const cursor = { n: 0.9, t: null, id: 'b' };
    expect(decodeKeysetCursor(encodeKeysetCursor(cursor))).toEqual(cursor);
    expect(decodeKeysetCursor('%%%')).toBeNull();
    expect(decodeKeysetCursor(undefined)).toBeNull();
    expect(isAfterCursor('relevance', { key: { n: 0.8, t: null }, id: 'a' }, cursor)).toBe(true);
    expect(isAfterCursor('relevance', { key: { n: 0.9, t: null }, id: 'c' }, cursor)).toBe(true);
    expect(isAfterCursor('relevance', { key: { n: 0.9, t: null }, id: 'a' }, cursor)).toBe(false);
    expect(isAfterCursor('relevance', { key: { n: 1, t: null }, id: 'z' }, cursor)).toBe(false);
  });
});

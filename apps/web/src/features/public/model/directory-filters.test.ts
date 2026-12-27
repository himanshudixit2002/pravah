import { describe, expect, it } from 'vitest';
import {
  activeFilterCount,
  defaultDirectoryFilters,
  parseDirectoryFilters,
  parseSearchFilters,
  serializeDirectoryFilters,
  serializeSearchFilters,
  toDirectoryQuery,
  toQueryString,
} from './directory-filters';

describe('directory filters as URL state', () => {
  it('reads every filter from search params', () => {
    const filters = parseDirectoryFilters(
      new URLSearchParams(
        'category=cafe&city=Pune&lat=18.52043&lng=73.85674&radius=5&open=1&offers=1&verified=true&rating=4&sort=distance&view=map',
      ),
    );
    expect(filters).toEqual({
      category: 'cafe',
      city: 'Pune',
      near: { latitude: 18.52, longitude: 73.86 },
      radiusKm: 5,
      openNow: true,
      hasOffers: true,
      verified: true,
      minRating: 4,
      sort: 'distance',
      view: 'map',
    });
  });

  it('accepts the record shape Next.js passes to pages (first value wins)', () => {
    const filters = parseDirectoryFilters({ category: ['bakery', 'cafe'], open: '1' });
    expect(filters.category).toBe('bakery');
    expect(filters.openNow).toBe(true);
  });

  it('falls back to defaults for unknown or malformed values instead of failing', () => {
    expect(
      parseDirectoryFilters(
        new URLSearchParams('category=Not A Key&radius=7&rating=2&sort=cheapest&view=grid&lat=x&lng=1'),
      ),
    ).toEqual(defaultDirectoryFilters());
  });

  it('drops distance sorting and the radius when there is no location', () => {
    const filters = parseDirectoryFilters(new URLSearchParams('sort=distance&radius=5'));
    expect(filters.sort).toBe('featured');
    expect(filters.radiusKm).toBeNull();
  });

  it('rejects coordinates outside the globe', () => {
    expect(parseDirectoryFilters(new URLSearchParams('lat=91&lng=10')).near).toBeNull();
    expect(parseDirectoryFilters(new URLSearchParams('lat=10&lng=181')).near).toBeNull();
  });

  it('writes only what differs from the defaults, in a stable order', () => {
    expect(toQueryString(serializeDirectoryFilters(defaultDirectoryFilters()))).toBe('');
    const params = serializeDirectoryFilters({
      ...defaultDirectoryFilters(),
      verified: true,
      category: 'salon_spa',
      minRating: 4.5,
      sort: 'rating',
    });
    expect(params.toString()).toBe('category=salon_spa&verified=1&rating=4.5&sort=rating');
  });

  it('round-trips: parse(serialize(filters)) gives the same filters', () => {
    const filters = {
      ...defaultDirectoryFilters(),
      category: 'grocery',
      near: { latitude: 26.91, longitude: 75.79 },
      radiusKm: 10,
      openNow: true,
      sort: 'distance' as const,
      view: 'map' as const,
    };
    expect(parseDirectoryFilters(serializeDirectoryFilters(filters))).toEqual(filters);
  });

  it('never writes precise coordinates to the URL', () => {
    const params = serializeDirectoryFilters({
      ...defaultDirectoryFilters(),
      near: { latitude: 12.971598, longitude: 77.594566 },
    });
    expect(params.get('lat')).toBe('12.97');
    expect(params.get('lng')).toBe('77.59');
  });

  it('counts active filters without sort and view', () => {
    expect(activeFilterCount(defaultDirectoryFilters())).toBe(0);
    expect(
      activeFilterCount({
        ...defaultDirectoryFilters(),
        openNow: true,
        hasOffers: true,
        minRating: 4,
        sort: 'rating',
        view: 'map',
      }),
    ).toBe(3);
  });

  it('maps filters to the marketplace query, leaving unset filters out', () => {
    expect(toDirectoryQuery(defaultDirectoryFilters())).toEqual({ sort: 'featured' });
    expect(
      toDirectoryQuery({
        ...defaultDirectoryFilters(),
        near: { latitude: 18.52, longitude: 73.86 },
        radiusKm: 2,
        verified: true,
        sort: 'distance',
      }),
    ).toEqual({ latitude: 18.52, longitude: 73.86, radiusKm: 2, verified: true, sort: 'distance' });
  });
});

describe('search filters', () => {
  it('reads the query and kind, with relevance as the default sort', () => {
    const filters = parseSearchFilters(new URLSearchParams('q=%20chai%20poin%20&kind=business'));
    expect(filters.query).toBe('chai poin');
    expect(filters.kind).toBe('business');
    expect(filters.sort).toBe('relevance');
  });

  it('writes the query first and omits the default sort', () => {
    const params = serializeSearchFilters({
      ...parseSearchFilters(new URLSearchParams()),
      query: 'kurta',
      kind: 'product',
      openNow: true,
    });
    expect(params.toString()).toBe('q=kurta&kind=product&open=1');
  });

  it('caps the query length', () => {
    const long = 'a'.repeat(300);
    expect(parseSearchFilters(new URLSearchParams({ q: long })).query).toHaveLength(100);
  });
});

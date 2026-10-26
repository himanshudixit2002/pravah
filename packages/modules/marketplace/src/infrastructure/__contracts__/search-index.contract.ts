import { normalizePageRequest, type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type DirectoryEntry } from '../../domain/directory-entry';
import { NO_FILTERS } from '../../domain/directory-query';
import { type SearchIndex, type SearchRequest } from '../../domain/ports';
import { type SearchDocument } from '../../domain/search-document';

export interface SearchIndexFixture {
  readonly index: SearchIndex;
  /** Makes businesses known to the index's business filters (listed or not, as given). */
  seedBusinesses(entries: readonly DirectoryEntry[]): Promise<void>;
  /** A listed business, a verified listed business and an unlisted one. */
  readonly listed: DirectoryEntry;
  readonly verified: DirectoryEntry;
  readonly unlisted: DirectoryEntry;
  readonly now: Date;
}

function doc(
  org: OrganizationId,
  kind: SearchDocument['kind'],
  refId: string,
  title: string,
  now: Date,
  extra: Partial<SearchDocument> = {},
): SearchDocument {
  return {
    kind,
    refId,
    organizationId: org,
    title,
    body: '',
    tags: [],
    slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    categoryKey: null,
    location: null,
    updatedAt: now,
    ...extra,
  };
}

const ID = (n: number) => `51000000-0000-4000-8000-00000000000${n}`;

function request(query: string | null, extra: Partial<SearchRequest> = {}): SearchRequest {
  return {
    query,
    kinds: [],
    filters: NO_FILTERS,
    sort: query === null ? 'name' : 'relevance',
    page: normalizePageRequest({ limit: 10 }),
    ...extra,
  };
}

/** Every SearchIndex adapter: ranking ladder, typo tolerance, filters, removal, keyset pages, suggestions. */
export const searchIndexContract: ContractSuite<SearchIndexFixture> = (factory) => {
  it('ranks exact titles first, then prefixes, and tolerates typos', async () => {
    const f = await factory();
    await f.seedBusinesses([f.listed, f.verified, f.unlisted]);
    await f.index.index(doc(f.listed.organizationId, 'business', ID(1), 'Chai Point', f.now));
    await f.index.index(
      doc(f.listed.organizationId, 'product', ID(2), 'Chai Point Special Masala', f.now),
    );
    await f.index.index(doc(f.verified.organizationId, 'product', ID(3), 'Cold Coffee', f.now));
    const exact = await f.index.search(request('chai point'));
    expect(exact.ok && exact.value.items.map((h) => h.document.title)).toEqual([
      'Chai Point',
      'Chai Point Special Masala',
    ]);
    const typo = await f.index.search(request('chia point'));
    expect(typo.ok && typo.value.items.map((h) => h.document.refId)).toContain(ID(1));
    const prefix = await f.index.search(request('chai poin'));
    expect(prefix.ok && prefix.value.items[0]?.document.title).toBe('Chai Point');
    expect(prefix.ok && prefix.value.items[0]?.businessSlug).toBe(f.listed.slug);
  });

  it('filters by kind and business facts, and never returns unlisted businesses', async () => {
    const f = await factory();
    await f.seedBusinesses([f.listed, f.verified, f.unlisted]);
    await f.index.index(doc(f.listed.organizationId, 'business', ID(1), 'Chai Point', f.now));
    await f.index.index(doc(f.verified.organizationId, 'product', ID(2), 'Chai Latte', f.now));
    await f.index.index(doc(f.unlisted.organizationId, 'product', ID(3), 'Chai Secret', f.now));
    const products = await f.index.search(request('chai', { kinds: ['product'] }));
    expect(products.ok && products.value.items.map((h) => h.document.refId)).toEqual([ID(2)]);
    const verified = await f.index.search(
      request('chai', { filters: { ...NO_FILTERS, verified: true } }),
    );
    expect(verified.ok && verified.value.items.map((h) => h.document.refId)).toEqual([ID(2)]);
    const all = await f.index.search(request('chai'));
    expect(all.ok && all.value.items.map((h) => h.document.refId)).not.toContain(ID(3));
  });

  it('replaces a document on re-index and forgets removed ones', async () => {
    const f = await factory();
    await f.seedBusinesses([f.listed]);
    await f.index.index(doc(f.listed.organizationId, 'product', ID(1), 'Old Name', f.now));
    await f.index.index(doc(f.listed.organizationId, 'product', ID(1), 'Kaju Katli', f.now));
    const renamed = await f.index.search(request('kaju'));
    expect(renamed.ok && renamed.value.items.map((h) => h.document.title)).toEqual(['Kaju Katli']);
    const old = await f.index.search(request('old name'));
    expect(old.ok && old.value.items).toEqual([]);
    expect((await f.index.remove('product', ID(1))).ok).toBe(true);
    const gone = await f.index.search(request('kaju'));
    expect(gone.ok && gone.value.items).toEqual([]);
  });

  it('pages with keyset cursors without overlap', async () => {
    const f = await factory();
    await f.seedBusinesses([f.listed]);
    for (const [n, title] of ['Apple', 'Banana', 'Cherry', 'Date', 'Elderberry'].entries()) {
      await f.index.index(doc(f.listed.organizationId, 'product', ID(n + 1), title, f.now));
    }
    const first = await f.index.search(
      request(null, { kinds: ['product'], page: normalizePageRequest({ limit: 2 }) }),
    );
    expect(first.ok && first.value.items.map((h) => h.document.title)).toEqual(['Apple', 'Banana']);
    const cursor = first.ok ? (first.value.nextCursor ?? undefined) : undefined;
    expect(cursor).toBeDefined();
    const second = await f.index.search(
      request(null, { kinds: ['product'], page: normalizePageRequest({ limit: 2, cursor }) }),
    );
    expect(second.ok && second.value.items.map((h) => h.document.title)).toEqual([
      'Cherry',
      'Date',
    ]);
  });

  it('suggests titles starting with the prefix first, then word matches, without duplicates', async () => {
    const f = await factory();
    await f.seedBusinesses([f.listed, f.unlisted]);
    await f.index.index(doc(f.listed.organizationId, 'product', ID(1), 'Mysore Pak', f.now));
    await f.index.index(
      doc(f.listed.organizationId, 'product', ID(2), 'Royal Mysore Pak Box', f.now),
    );
    await f.index.index(doc(f.unlisted.organizationId, 'product', ID(3), 'Mysore Secret', f.now));
    const suggestions = await f.index.suggest('mysore', 5);
    expect(suggestions.ok && suggestions.value.map((s) => s.title)).toEqual([
      'Mysore Pak',
      'Royal Mysore Pak Box',
    ]);
    const limited = await f.index.suggest('mysore', 1);
    expect(limited.ok && limited.value).toHaveLength(1);
  });
};

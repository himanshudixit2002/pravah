import { ok, type AsyncResult, type OrganizationId, type Page } from '@pravah/kernel';
import { type DirectoryEntry } from '../../domain/directory-entry';
import {
  distanceFrom,
  matchesFilters,
  sortKeyOf,
  type DirectoryFilters,
} from '../../domain/directory-query';
import {
  type DirectoryHit,
  type DirectoryQuery,
  type DirectoryReadModel,
  type MapPoint,
} from '../../domain/ports';
import { keysetPage, type Keyed } from './paging';
import { type InMemoryMarketplaceStore } from './store';

/** Public directory reads over the in-memory rows (same filters, sorts and cursors as `marketplace_search`). */
export class InMemoryDirectoryReadModel implements DirectoryReadModel {
  constructor(private readonly store: InMemoryMarketplaceStore) {}

  list(query: DirectoryQuery): AsyncResult<Page<DirectoryHit>> {
    const now = this.store.clock.now();
    const rows: Keyed<DirectoryHit>[] = [];
    for (const entry of this.store.directory.values()) {
      if (!matchesFilters(entry, query.filters, now)) continue;
      const distanceKm = distanceFrom(entry, query.filters.near);
      // distance sorts list located businesses only
      if (query.sort === 'distance' && distanceKm === null) continue;
      rows.push({
        item: { entry, distanceKm },
        key: sortKeyOf(query.sort, entry, distanceKm, 0),
        id: entry.organizationId,
      });
    }
    const page = keysetPage(rows, query.sort, query.page);
    return Promise.resolve(
      ok({ items: page.items.map((r) => r.item), nextCursor: page.nextCursor }),
    );
  }

  mapPoints(filters: DirectoryFilters, limit: number): AsyncResult<MapPoint[]> {
    const now = this.store.clock.now();
    const points: MapPoint[] = [];
    for (const entry of [...this.store.directory.values()].sort(byName)) {
      if (points.length >= limit) break;
      if (entry.location === null || !matchesFilters(entry, filters, now)) continue;
      points.push({
        organizationId: entry.organizationId,
        slug: entry.slug,
        displayName: entry.displayName,
        primaryCategory: entry.primaryCategory,
        location: entry.location,
        isVerified: entry.isVerified,
        hasLiveOffers: entry.hasLiveOffers,
      });
    }
    return Promise.resolve(ok(points));
  }

  findBySlug(slug: string): AsyncResult<DirectoryEntry | null> {
    const wanted = slug.toLowerCase();
    const entry =
      [...this.store.directory.values()].find((e) => e.isListed && e.slug === wanted) ?? null;
    return Promise.resolve(ok(entry));
  }

  findByIds(ids: readonly OrganizationId[]): AsyncResult<DirectoryEntry[]> {
    return Promise.resolve(
      ok(
        ids.flatMap((id) => {
          const entry = this.store.listedEntry(id);
          return entry === null ? [] : [entry];
        }),
      ),
    );
  }

  categoryCounts(
    groups: ReadonlyMap<string, readonly string[]>,
  ): AsyncResult<ReadonlyMap<string, number>> {
    const listed = [...this.store.directory.values()].filter((e) => e.isListed);
    const counts = new Map<string, number>();
    for (const [key, keys] of groups) {
      counts.set(key, listed.filter((e) => e.categories.some((c) => keys.includes(c))).length);
    }
    return Promise.resolve(ok(counts));
  }
}

function byName(a: DirectoryEntry, b: DirectoryEntry): number {
  return (
    a.displayName.toLowerCase().localeCompare(b.displayName.toLowerCase()) ||
    a.organizationId.localeCompare(b.organizationId)
  );
}

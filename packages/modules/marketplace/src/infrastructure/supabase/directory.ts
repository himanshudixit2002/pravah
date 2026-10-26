import { err, ok, type AsyncResult, type OrganizationId, type Page } from '@pravah/kernel';
import { z } from 'zod';
import { type DirectoryEntry } from '../../domain/directory-entry';
import { type DirectoryFilters } from '../../domain/directory-query';
import {
  type DirectoryHit,
  type DirectoryQuery,
  type DirectoryReadModel,
  type DirectoryRepository,
  type MapPoint,
  type RefreshOptions,
} from '../../domain/ports';
import {
  FUNCTIONS,
  RowShapeInvalid,
  TABLES,
  asMarketplaceClientLike,
  many,
  mapSupabaseError,
  one,
  parseRow,
  run,
  type MarketplaceClient,
  type MarketplaceClientLike,
} from './client';
import { cursorJson, pageFromKeyed } from './paging';
import { ListDirectoryRowSchema } from './rows-content';
import { DIRECTORY_COLUMNS, DirectoryRowSchema, toDirectoryEntry } from './rows-directory';

/** Filter arguments shared by `marketplace_list_directory` and `marketplace_search`. */
export function filterArgs(filters: DirectoryFilters): Record<string, unknown> {
  return {
    p_lat: filters.near?.point.latitude ?? null,
    p_lng: filters.near?.point.longitude ?? null,
    p_radius_km: filters.near?.radiusKm ?? null,
    p_categories: filters.categories.length === 0 ? null : filters.categories,
    p_city: filters.city,
    p_open_now: filters.openNow,
    p_verified: filters.verified,
    p_has_offers: filters.hasOffers,
    p_min_rating: filters.minRating,
  };
}

/** Worker writes: every rebuild runs in `marketplace_refresh_business` (one transaction). */
export class SupabaseDirectoryRepository implements DirectoryRepository {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  async refresh(
    organizationId: OrganizationId,
    options: RefreshOptions = {},
  ): AsyncResult<DirectoryEntry | null> {
    const row = await one(
      this.db.rpc(FUNCTIONS.refreshBusiness, {
        p_org: organizationId,
        p_plan:
          options.plan === undefined
            ? null
            : { priority: options.plan.priority, customTheme: options.plan.customTheme },
        p_verified: options.verified ?? null,
      }),
      DirectoryRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toDirectoryEntry(row.value));
  }

  async refreshStale(limit: number): AsyncResult<number> {
    const { data, error } = await run(this.db.rpc(FUNCTIONS.refreshStale, { p_limit: limit }));
    if (error) return err(mapSupabaseError(error));
    const count = parseRow(z.number().int(), data);
    return count.ok ? ok(count.value) : count;
  }

  async setFeatured(
    organizationId: OrganizationId,
    featured: boolean,
  ): AsyncResult<DirectoryEntry | null> {
    const row = await one(
      this.db.rpc(FUNCTIONS.setFeatured, { p_org: organizationId, p_featured: featured }),
      DirectoryRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toDirectoryEntry(row.value));
  }

  async findById(organizationId: OrganizationId): AsyncResult<DirectoryEntry | null> {
    const row = await one(
      this.db
        .from(TABLES.directory)
        .select(DIRECTORY_COLUMNS)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      DirectoryRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toDirectoryEntry(row.value));
  }
}

/** Public reads: the anon or user client; RLS and the column grants serve listed rows only. */
export class SupabaseDirectoryReadModel implements DirectoryReadModel {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  async list(query: DirectoryQuery): AsyncResult<Page<DirectoryHit>> {
    const rows = await many(
      this.db.rpc(FUNCTIONS.listDirectory, {
        ...filterArgs(query.filters),
        p_sort: query.sort,
        p_limit: query.page.limit + 1,
        p_cursor: cursorJson(query.page),
      }),
      ListDirectoryRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromKeyed(
        rows.value.map((r) => ({
          item: { entry: toDirectoryEntry(r.entry), distanceKm: r.distance_km },
          n: r.sort_num,
          t: r.sort_text,
          id: r.entry.organization_id,
        })),
        query.page.limit,
      ),
    );
  }

  async mapPoints(filters: DirectoryFilters, limit: number): AsyncResult<MapPoint[]> {
    const rows = await many(
      this.db.rpc(FUNCTIONS.listDirectory, {
        ...filterArgs(filters),
        p_sort: 'name',
        p_limit: limit,
        p_cursor: null,
      }),
      ListDirectoryRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      rows.value.flatMap((r) => {
        const e = toDirectoryEntry(r.entry);
        return e.location === null
          ? []
          : [
              {
                organizationId: e.organizationId,
                slug: e.slug,
                displayName: e.displayName,
                primaryCategory: e.primaryCategory,
                location: e.location,
                isVerified: e.isVerified,
                hasLiveOffers: e.hasLiveOffers,
              },
            ];
      }),
    );
  }

  async findBySlug(slug: string): AsyncResult<DirectoryEntry | null> {
    const row = await one(
      this.db
        .from(TABLES.directory)
        .select(DIRECTORY_COLUMNS)
        .eq('slug', slug.toLowerCase())
        .eq('is_listed', true)
        .maybeSingle(),
      DirectoryRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toDirectoryEntry(row.value));
  }

  async findByIds(ids: readonly OrganizationId[]): AsyncResult<DirectoryEntry[]> {
    if (ids.length === 0) return ok([]);
    const rows = await many(
      this.db
        .from(TABLES.directory)
        .select(DIRECTORY_COLUMNS)
        .in('organization_id', ids)
        .eq('is_listed', true),
      DirectoryRowSchema,
    );
    if (!rows.ok) return rows;
    const byId = new Map(rows.value.map((r) => [r.organization_id, toDirectoryEntry(r)]));
    return ok(ids.flatMap((id) => byId.get(id) ?? []));
  }

  async categoryCounts(
    groups: ReadonlyMap<string, readonly string[]>,
  ): AsyncResult<ReadonlyMap<string, number>> {
    const { data, error } = await run(
      this.db.rpc(FUNCTIONS.categoryCounts, { p_groups: Object.fromEntries(groups) }),
    );
    if (error) return err(mapSupabaseError(error));
    const counts = parseRow(z.record(z.string(), z.number().int()), data ?? {});
    if (!counts.ok) return err(RowShapeInvalid({ reason: 'category counts' }));
    return ok(new Map(Object.entries(counts.value).map(([key, count]) => [key, count])));
  }
}

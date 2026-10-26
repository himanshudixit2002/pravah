import {
  asId,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import { z } from 'zod';
import { type FollowedBusiness, type FollowRepository } from '../../domain/ports';
import {
  FUNCTIONS,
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
import { newestFirstFilter, pageFromKeyed } from './paging';
import { FollowRowSchema } from './rows-content';

const BooleanResult = z.boolean();
const UuidList = z.array(z.uuid());

/** Follows: writes through `marketplace_follow` / `marketplace_unfollow` (they append the events). */
export class SupabaseFollowRepository implements FollowRepository {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  follow(_userId: UserId, organizationId: OrganizationId, _at: Date): AsyncResult<boolean> {
    // the session's user follows; SQL stamps its own time
    return this.flag(FUNCTIONS.follow, organizationId);
  }

  unfollow(_userId: UserId, organizationId: OrganizationId): AsyncResult<boolean> {
    return this.flag(FUNCTIONS.unfollow, organizationId);
  }

  private async flag(fn: string, organizationId: OrganizationId): AsyncResult<boolean> {
    const { data, error } = await run(
      this.db.rpc(fn, { p_org: organizationId, p_correlation_id: null }),
    );
    if (error) return err(mapSupabaseError(error));
    return parseRow(BooleanResult, data);
  }

  async isFollowing(userId: UserId, organizationId: OrganizationId): AsyncResult<boolean> {
    const row = await one(
      this.db
        .from(TABLES.follows)
        .select('organization_id, created_at')
        .eq('user_id', userId)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      FollowRowSchema,
    );
    return row.ok ? ok(row.value !== null) : row;
  }

  async listForUser(userId: UserId, page: PageRequest): AsyncResult<Page<FollowedBusiness>> {
    let query = this.db
      .from(TABLES.follows)
      .select('organization_id, created_at')
      .eq('user_id', userId);
    const after = newestFirstFilter(page, 'created_at', 'organization_id');
    if (after !== null) query = query.or(after);
    const rows = await many(
      query
        .order('created_at', { ascending: false })
        .order('organization_id')
        .limit(page.limit + 1),
      FollowRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromKeyed(
        rows.value.map((r) => ({
          item: {
            organizationId: asId<'OrganizationId'>(r.organization_id),
            followedAt: r.created_at,
          },
          n: r.created_at.getTime(),
          t: null,
          id: r.organization_id,
        })),
        page.limit,
      ),
    );
  }

  async followerUserIds(organizationId: OrganizationId): AsyncResult<UserId[]> {
    const { data, error } = await run(
      this.db.rpc(FUNCTIONS.followerUserIds, { p_org: organizationId }),
    );
    if (error) return err(mapSupabaseError(error));
    const ids = parseRow(UuidList, data ?? []);
    return ids.ok ? ok(ids.value.map((id) => asId<'UserId'>(id))) : ids;
  }
}

import {
  normalizePageRequest,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type BusinessCardDto } from '../../contracts/directory';
import { HomeFeedInputSchema, type HomeFeedDto, type HomeFeedInput } from '../../contracts/pages';
import { NO_FILTERS, type DirectoryFilters } from '../../domain/directory-query';
import { type DirectorySort } from '../../domain/types';
import { type MarketplaceDeps } from '../deps';
import { toBusinessCardDto, toLiveOfferDto, toMoneyDto, toWinnerDto } from '../dto';
import { parseInput } from '../validate';
import { businessesById } from './business-lookup';
import { categoriesWithCounts } from './categories';

export const HOME_WINNERS = 12;

type Deps = Pick<
  MarketplaceDeps,
  | 'directoryRead'
  | 'liveOffers'
  | 'winners'
  | 'follows'
  | 'wallet'
  | 'draws'
  | 'taxonomy'
  | 'config'
>;

/**
 * The home page in one call (SPEC: category browser, featured and newly joined businesses, live
 * campaigns with countdowns, trending offers, recent winners, nearby businesses) plus the personal
 * sections for a signed-in customer (followed businesses, expiring vouchers, upcoming draws).
 */
export class GetHomeFeedQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: HomeFeedInput, ctx: ActorContext): AsyncResult<HomeFeedDto> {
    const parsed = parseInput(HomeFeedInputSchema, input);
    if (!parsed.ok) return parsed;
    const now = ctx.clock.now();
    const size = parsed.value.limit ?? this.deps.config.homeSectionSize;
    const nodes = await this.deps.taxonomy.list();
    if (!nodes.ok) return nodes;
    const nearbyFilters: DirectoryFilters | null =
      parsed.value.latitude !== undefined && parsed.value.longitude !== undefined
        ? {
            ...NO_FILTERS,
            near: {
              point: { latitude: parsed.value.latitude, longitude: parsed.value.longitude },
              radiusKm: this.deps.config.nearbyRadiusKm,
            },
          }
        : parsed.value.city !== undefined
          ? { ...NO_FILTERS, city: parsed.value.city }
          : null;
    const [categories, featured, newest, nearby, live, trending, winners] = await Promise.all([
      categoriesWithCounts(this.deps.directoryRead, nodes.value),
      this.cards(NO_FILTERS, 'featured', size, now),
      this.cards(NO_FILTERS, 'newest', size, now),
      nearbyFilters === null
        ? Promise.resolve(ok([]))
        : this.cards(nearbyFilters, nearbyFilters.near === null ? 'rating' : 'distance', size, now),
      this.deps.liveOffers.listLive(now, { limit: size }),
      this.deps.liveOffers.trending(now, size),
      this.deps.winners.recent({ limit: HOME_WINNERS }),
    ]);
    if (!categories.ok) return categories;
    if (!featured.ok) return featured;
    if (!newest.ok) return newest;
    if (!nearby.ok) return nearby;
    if (!live.ok) return live;
    if (!trending.ok) return trending;
    if (!winners.ok) return winners;
    const owners = await businessesById(this.deps.directoryRead, [
      ...live.value.map((o) => o.organizationId),
      ...trending.value.map((o) => o.organizationId),
      ...winners.value.map((w) => w.organizationId),
    ]);
    if (!owners.ok) return owners;
    const personal = ctx.actorId === null ? ok(null) : await this.personal(ctx.actorId, size, now);
    if (!personal.ok) return personal;
    const owner = (id: string) => owners.value.get(id) ?? null;
    return ok({
      categories: categories.value.filter((c) => c.parentKey === null || c.businessCount > 0),
      featured: featured.value,
      newlyJoined: newest.value,
      liveCampaigns: live.value.map((o) => toLiveOfferDto(o, owner(o.organizationId), now)),
      trendingOffers: trending.value.map((o) => toLiveOfferDto(o, owner(o.organizationId), now)),
      recentWinners: winners.value.map((w) => toWinnerDto(w, owner(w.organizationId))),
      nearby: nearby.value,
      personal: personal.value,
    });
  }

  private async cards(
    filters: DirectoryFilters,
    sort: DirectorySort,
    limit: number,
    now: Date,
  ): Promise<Result<BusinessCardDto[], DomainError>> {
    const page = await this.deps.directoryRead.list({
      filters,
      sort,
      page: normalizePageRequest({ limit }),
    });
    if (!page.ok) return page;
    return ok(page.value.items.map((hit) => toBusinessCardDto(hit.entry, now, hit.distanceKm)));
  }

  private async personal(
    userId: UserId,
    size: number,
    now: Date,
  ): Promise<Result<NonNullable<HomeFeedDto['personal']>, DomainError>> {
    const [follows, vouchers, draws] = await Promise.all([
      this.deps.follows.listForUser(userId, normalizePageRequest({ limit: size })),
      this.deps.wallet.expiringVouchers(userId, now, size),
      this.deps.draws.upcomingDraws(userId, now, size),
    ]);
    if (!follows.ok) return follows;
    if (!vouchers.ok) return vouchers;
    if (!draws.ok) return draws;
    const businesses = await this.deps.directoryRead.findByIds(
      follows.value.items.map((f) => f.organizationId),
    );
    if (!businesses.ok) return businesses;
    return ok({
      following: businesses.value.map((b) => toBusinessCardDto(b, now)),
      expiringVouchers: vouchers.value.map((v) => ({
        voucherId: v.voucherId,
        organizationId: v.organizationId,
        businessName: v.businessName,
        title: v.title,
        value: v.value === null ? null : toMoneyDto(v.value),
        expiresAt: v.expiresAt.toISOString(),
      })),
      upcomingDraws: draws.value.map((d) => ({
        drawId: d.drawId,
        organizationId: d.organizationId,
        businessName: d.businessName,
        name: d.name,
        scheduledAt: d.scheduledAt.toISOString(),
        entries: d.entries,
      })),
    });
  }
}

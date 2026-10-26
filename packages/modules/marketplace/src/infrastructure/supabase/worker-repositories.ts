import {
  asId,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { z } from 'zod';
import { type LiveOffer, type OfferEndReason } from '../../domain/live-offer';
import {
  type LiveCampaignReadModel,
  type LiveOfferListOptions,
  type RatingRepository,
  type TargetedMessageLog,
  type WinnerTickerReadModel,
} from '../../domain/ports';
import {
  EMPTY_RATING,
  averageOf,
  type RatingAggregate,
  type RatingSnapshot,
} from '../../domain/rating';
import { type CampaignId } from '../../domain/types';
import { type WinnerTickerEntry } from '../../domain/winner-ticker';
import {
  FUNCTIONS,
  TABLES,
  asMarketplaceClientLike,
  exec,
  many,
  mapSupabaseError,
  one,
  parseRow,
  run,
  type MarketplaceClient,
  type MarketplaceClientLike,
} from './client';
import {
  OFFER_COLUMNS,
  OfferRowSchema,
  RatingRowSchema,
  WINNER_COLUMNS,
  WinnerRowSchema,
  offerToJson,
  toLiveOffer,
  toWinnerEntry,
} from './rows-content';

/*
 * Read models other contexts' events feed. Writes are worker functions (service role); reads of
 * live offers and winners are public (anon client, RLS keeps them to listed businesses).
 */

export class SupabaseLiveCampaignReadModel implements LiveCampaignReadModel {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  activate(offer: LiveOffer): AsyncResult<void> {
    return exec(this.db.rpc(FUNCTIONS.activateOffer, { p_offer: offerToJson(offer) }));
  }

  async end(
    organizationId: OrganizationId,
    campaignId: CampaignId,
    reason: OfferEndReason,
    at: Date,
  ): AsyncResult<LiveOffer | null> {
    const row = await one(
      this.db.rpc(FUNCTIONS.endOffer, {
        p_org: organizationId,
        p_campaign: campaignId,
        p_reason: reason,
        p_at: at.toISOString(),
      }),
      OfferRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toLiveOffer(row.value));
  }

  recordGrant(
    organizationId: OrganizationId,
    campaignId: CampaignId,
    eventId: string,
    at: Date,
  ): AsyncResult<void> {
    return exec(
      this.db.rpc(FUNCTIONS.recordGrant, {
        p_org: organizationId,
        p_campaign: campaignId,
        p_event_id: eventId,
        p_at: at.toISOString(),
      }),
    );
  }

  async find(campaignId: CampaignId): AsyncResult<LiveOffer | null> {
    const row = await one(
      this.db.from(TABLES.offers).select(OFFER_COLUMNS).eq('campaign_id', campaignId).maybeSingle(),
      OfferRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toLiveOffer(row.value));
  }

  async listLive(now: Date, options: LiveOfferListOptions): AsyncResult<LiveOffer[]> {
    let query = this.liveQuery(now);
    if (options.organizationId !== undefined)
      query = query.eq('organization_id', options.organizationId);
    const rows = await many(
      query
        .order('ends_at', { ascending: true, nullsFirst: false })
        .order('campaign_id')
        .limit(options.limit),
      OfferRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toLiveOffer)) : rows;
  }

  async trending(now: Date, limit: number): AsyncResult<LiveOffer[]> {
    const rows = await many(
      this.liveQuery(now)
        .order('recent_grants', { ascending: false })
        .order('starts_at', { ascending: false })
        .order('campaign_id')
        .limit(limit),
      OfferRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toLiveOffer)) : rows;
  }

  private liveQuery(now: Date) {
    const at = now.toISOString();
    return this.db
      .from(TABLES.offers)
      .select(OFFER_COLUMNS)
      .eq('is_active', true)
      .lte('starts_at', at)
      .or(`ends_at.is.null,ends_at.gt."${at}"`);
  }
}

export class SupabaseWinnerTicker implements WinnerTickerReadModel {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  /** Single-table worker write; a redelivered announcement is ignored by the unique winner id. */
  record(entry: WinnerTickerEntry): AsyncResult<void> {
    return exec(
      this.db.from(TABLES.winners).upsert(
        {
          winner_id: entry.winnerId,
          organization_id: entry.organizationId,
          draw_id: entry.drawId,
          masked_name: entry.maskedName,
          prize_name: entry.prizeName,
          announced_at: entry.announcedAt.toISOString(),
        },
        { onConflict: 'winner_id', ignoreDuplicates: true },
      ),
    );
  }

  async recent(options: {
    readonly organizationId?: OrganizationId | undefined;
    readonly limit: number;
  }): AsyncResult<WinnerTickerEntry[]> {
    let query = this.db.from(TABLES.winners).select(WINNER_COLUMNS);
    if (options.organizationId !== undefined)
      query = query.eq('organization_id', options.organizationId);
    const rows = await many(
      query.order('announced_at', { ascending: false }).order('winner_id').limit(options.limit),
      WinnerRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toWinnerEntry)) : rows;
  }
}

export class SupabaseRatingRepository implements RatingRepository {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  /** `marketplace_apply_rating` keeps the newest aggregate per subject and copies it onward. */
  apply(snapshot: RatingSnapshot): AsyncResult<void> {
    return exec(
      this.db.rpc(FUNCTIONS.applyRating, {
        p_org: snapshot.organizationId,
        p_subject_type: snapshot.subjectType,
        p_subject_id: snapshot.subjectId,
        p_count: snapshot.aggregate.count,
        p_average: snapshot.aggregate.count === 0 ? null : averageOf(snapshot.aggregate),
        p_histogram: snapshot.aggregate.histogram,
        p_changed_at: snapshot.changedAt.toISOString(),
      }),
    );
  }

  async businessRating(organizationId: OrganizationId): AsyncResult<RatingAggregate> {
    const row = await one(
      this.db
        .from(TABLES.ratings)
        .select('rating_avg, rating_count, histogram')
        .eq('organization_id', organizationId)
        .maybeSingle(),
      RatingRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null) return ok(EMPTY_RATING);
    return ok({
      count: row.value.rating_count,
      averageHundredths: Math.round(row.value.rating_avg * 100),
      histogram: row.value.histogram,
    });
  }
}

const UuidList = z.array(z.uuid());
const Count = z.number().int();

export class SupabaseTargetedMessageLog implements TargetedMessageLog {
  private readonly db: MarketplaceClientLike;

  constructor(client: MarketplaceClient) {
    this.db = asMarketplaceClientLike(client);
  }

  async latestRecipients(organizationId: OrganizationId, segmentId: string): AsyncResult<UserId[]> {
    const { data, error } = await run(
      this.db.rpc(FUNCTIONS.segmentRecipients, { p_org: organizationId, p_segment: segmentId }),
    );
    if (error) return err(mapSupabaseError(error));
    const ids = parseRow(UuidList, data ?? []);
    return ids.ok ? ok(ids.value.map((id) => asId<'UserId'>(id))) : ids;
  }

  async fold(
    organizationId: OrganizationId,
    survivor: CustomerId,
    losers: readonly CustomerId[],
  ): AsyncResult<number> {
    const { data, error } = await run(
      this.db.rpc(FUNCTIONS.foldCustomers, {
        p_org: organizationId,
        p_survivor: survivor,
        p_losers: losers,
      }),
    );
    if (error) return err(mapSupabaseError(error));
    return parseRow(Count, data);
  }
}

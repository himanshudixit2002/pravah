import {
  Money,
  asId,
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
  type UserId,
} from '@pravah/kernel';
import { z } from 'zod';
import { DrawProofSchema } from '../../contracts/draws';
import { DRAW_MODES, DRAW_STATUSES, ENTROPY_SOURCES } from '../../domain/draw/draw-status';
import { ENTRY_SOURCES, ENTRY_STATUSES, INELIGIBLE_REASONS } from '../../domain/draw/entry';
import { type DrawProof, type PublishedCommitments } from '../../domain/draw/proof';
import { type DrawId } from '../../domain/ids';
import { GAMES } from '../../domain/instant-win/config';
import { PLAY_STATUSES } from '../../domain/instant-win/play';
import {
  type EngagementReadModel,
  type MergeFoldReport,
  type CustomerMergeFolder,
} from '../../domain/ports';
import {
  type DrawPublicView,
  type MyEntryView,
  type MyLoyaltyView,
  type MyPlayView,
  type MyWinningView,
  type UserPageQuery,
  type WallEntry,
  type WallQuery,
} from '../../domain/read-models';
import { WINNER_STATUSES } from '../../domain/winner';
import { LoyaltyAccount } from '../../domain/loyalty/account';
import { cursorOf, parseCursor } from '../cursor';
import {
  ENGAGEMENT_FUNCTIONS as FN,
  ENGAGEMENT_TABLES as T,
  fetchMany,
  fetchOne,
  type SupabaseLike,
} from './client';
import { AccountRowSchema, LedgerRowSchema, toAccountProps, toLedgerEntry, toLot } from './rows';

const ts = z.string().transform((s) => new Date(s));
const MoneyJson = z.object({ amount: z.string(), currency: z.string() });

const DrawPublicSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  organizationName: z.string(),
  campaignId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  status: z.enum(DRAW_STATUSES),
  mode: z.enum(DRAW_MODES),
  scheduledAt: ts,
  entriesCloseAt: ts,
  entropySource: z.enum(ENTROPY_SOURCES),
  entropyValue: z.string(),
  seedCommitmentHash: z.string().nullable(),
  committedEntryListHash: z.string().nullable(),
  entryListHash: z.string().nullable(),
  algorithmVersion: z.string(),
  compliance: z.object({
    terms: z.string(),
    jurisdiction: z.string(),
    eligibleRegions: z.array(z.string()),
    minimumAge: z.number().int().nullable(),
    freeEntryEnabled: z.boolean(),
  }),
  tiers: z.array(
    z.object({
      tierNo: z.number().int(),
      name: z.string(),
      winnerCount: z.number().int(),
      prizeId: z.string(),
      prizeName: z.string(),
      prizeImageFileIds: z.array(z.string()),
    }),
  ),
  entryCount: z.number().int(),
  completedAt: ts.nullable(),
  winners: z.array(
    z.object({ rank: z.number().int(), tierNo: z.number().int(), maskedName: z.string() }),
  ),
});

const WallRowSchema = z.object({
  winner_id: z.string(),
  organization_id: z.string(),
  organization_name: z.string(),
  campaign_id: z.string().nullable(),
  draw_id: z.string().nullable(),
  draw_name: z.string().nullable(),
  prize_name: z.string(),
  tier_no: z.number().int().nullable(),
  masked_name: z.string(),
  masked_phone: z.string().nullable(),
  announced_at: ts,
  photo_file_id: z.string().nullable(),
  testimonial: z.string().nullable(),
});

const MyEntrySchema = z.object({
  entryId: z.string(),
  organizationId: z.string(),
  organizationName: z.string(),
  campaignId: z.string(),
  drawId: z.string().nullable(),
  drawName: z.string().nullable(),
  drawStatus: z.enum(DRAW_STATUSES).nullable(),
  scheduledAt: ts.nullable(),
  source: z.enum(ENTRY_SOURCES),
  weight: z.number().int(),
  status: z.enum(ENTRY_STATUSES),
  ineligibleReason: z.enum(INELIGIBLE_REASONS).nullable(),
  createdAt: ts,
});

const MyPlaySchema = z.object({
  playId: z.string(),
  organizationId: z.string(),
  organizationName: z.string(),
  campaignId: z.string(),
  game: z.enum(GAMES).nullable(),
  status: z.enum(PLAY_STATUSES),
  outcome: z.enum(['win', 'lose']).nullable(),
  prizeName: z.string().nullable(),
  voucherValue: MoneyJson.nullable(),
  playedAt: ts.nullable(),
  createdAt: ts,
});

const MyWinningSchema = z.object({
  winnerId: z.string(),
  organizationId: z.string(),
  organizationName: z.string(),
  drawId: z.string().nullable(),
  drawName: z.string().nullable(),
  prizeId: z.string(),
  prizeName: z.string(),
  fulfilmentMethods: z.array(z.enum(['pickup', 'delivery'])),
  status: z.enum(WINNER_STATUSES),
  claimDeadline: ts,
  announcedAt: ts,
  photoOptIn: z.boolean(),
});

const TierJson = z.object({
  key: z.string(),
  name: z.string(),
  threshold: z.number().int(),
  earnMultiplierBp: z.number().int(),
  perks: z.array(z.string()),
});
const MyLoyaltySchema = z.object({
  organizationId: z.string(),
  customerId: z.string(),
  account: AccountRowSchema.nullable(),
  tiers: z.array(TierJson),
  redeemValueMinorPerPoint: z.string(),
  currency: z.string(),
  isActive: z.boolean(),
});

function pageOf<T extends { readonly at: Date; readonly id: string }, V>(
  rows: readonly T[],
  limit: number,
  map: (row: T) => V,
): Page<V> {
  const kept = rows.slice(0, limit);
  const last = kept[kept.length - 1];
  return {
    items: kept.map(map),
    nextCursor: rows.length > limit && last ? cursorOf(last.at, last.id) : null,
  };
}

/** Public and customer reads: `engagement_draw_public`, `draw_proofs`, `public_winners`, `engagement_my_*`. */
export class SupabaseEngagementReadModel implements EngagementReadModel {
  constructor(private readonly db: SupabaseLike) {}

  async drawPublic(drawId: DrawId): AsyncResult<DrawPublicView | null> {
    const row = await fetchOne(this.db.rpc(FN.drawPublic, { p_draw_id: drawId }), DrawPublicSchema);
    if (!row.ok) return row;
    const v = row.value;
    if (v === null) return ok(null);
    return ok({
      ...v,
      id: asId(v.id),
      organizationId: asId(v.organizationId),
      campaignId: asId(v.campaignId),
      entropy: { source: v.entropySource, value: v.entropyValue },
      tiers: v.tiers.map((t) => ({
        ...t,
        prizeId: asId(t.prizeId),
        prizeImageFileIds: t.prizeImageFileIds.map((f) => asId<'FileId'>(f)),
      })),
    });
  }

  async drawProof(
    drawId: DrawId,
  ): AsyncResult<{ readonly proof: DrawProof; readonly published: PublishedCommitments } | null> {
    const row = await fetchOne(
      this.db.from(T.proofs).select('proof').eq('draw_id', drawId).maybeSingle(),
      z.object({ proof: DrawProofSchema }),
    );
    if (!row.ok) return row;
    if (row.value === null) return ok(null);
    const view = await this.drawPublic(drawId);
    if (!view.ok) return view;
    return ok({
      // The stored proof is the one the run published; the public commitments come from the draw record.
      proof: row.value.proof,
      published: {
        seedCommitmentHash: view.value?.seedCommitmentHash ?? null,
        committedEntryListHash: view.value?.committedEntryListHash ?? null,
      },
    });
  }

  async winnersWall(query: WallQuery): AsyncResult<Page<WallEntry>> {
    const cursor = parseCursor(query.cursor);
    if (!cursor.ok) return cursor;
    let q = this.db.from(T.wall).select('*');
    if (query.campaignId !== null) q = q.eq('campaign_id', query.campaignId);
    if (query.organizationId !== null) q = q.eq('organization_id', query.organizationId);
    if (cursor.value)
      q = q.or(
        `announced_at.lt.${cursor.value.at},and(announced_at.eq.${cursor.value.at},winner_id.lt.${cursor.value.id})`,
      );
    const rows = await fetchMany(
      q
        .order('announced_at', { ascending: false })
        .order('winner_id', { ascending: false })
        .limit(query.limit + 1),
      WallRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageOf(
        rows.value.map((r) => ({ ...r, at: r.announced_at, id: r.winner_id })),
        query.limit,
        (r) => ({
          winnerId: asId(r.winner_id),
          organizationId: asId(r.organization_id),
          organizationName: r.organization_name,
          campaignId: r.campaign_id === null ? null : asId(r.campaign_id),
          drawId: r.draw_id === null ? null : asId(r.draw_id),
          drawName: r.draw_name,
          prizeName: r.prize_name,
          tierNo: r.tier_no,
          maskedName: r.masked_name,
          maskedPhone: r.masked_phone,
          announcedAt: r.announced_at,
          photoFileId: r.photo_file_id === null ? null : asId(r.photo_file_id),
          testimonial: r.testimonial,
        }),
      ),
    );
  }

  private args(page: UserPageQuery): Record<string, unknown> | null {
    const cursor = parseCursor(page.cursor);
    if (!cursor.ok) return null;
    return {
      p_limit: page.limit + 1,
      p_before_at: cursor.value?.at ?? null,
      p_before_id: cursor.value?.id ?? null,
    };
  }

  async myEntries(_userId: UserId, page: UserPageQuery): AsyncResult<Page<MyEntryView>> {
    const args = this.args(page);
    const rows = await fetchMany(this.db.rpc(FN.myEntries, args ?? {}), MyEntrySchema);
    if (!rows.ok) return rows;
    return ok(
      pageOf(
        rows.value.map((r) => ({ ...r, at: r.createdAt, id: r.entryId })),
        page.limit,
        (r) => ({
          entryId: asId(r.entryId),
          organizationId: asId(r.organizationId),
          organizationName: r.organizationName,
          campaignId: asId(r.campaignId),
          drawId: r.drawId === null ? null : asId(r.drawId),
          drawName: r.drawName,
          drawStatus: r.drawStatus,
          scheduledAt: r.scheduledAt,
          source: r.source,
          weight: r.weight,
          status: r.status,
          ineligibleReason: r.ineligibleReason,
          createdAt: r.createdAt,
        }),
      ),
    );
  }

  async myPlays(_userId: UserId, page: UserPageQuery): AsyncResult<Page<MyPlayView>> {
    const rows = await fetchMany(this.db.rpc(FN.myPlays, this.args(page) ?? {}), MyPlaySchema);
    if (!rows.ok) return rows;
    return ok(
      pageOf(
        rows.value.map((r) => ({ ...r, at: r.createdAt, id: r.playId })),
        page.limit,
        (r) => ({
          playId: asId(r.playId),
          organizationId: asId(r.organizationId),
          organizationName: r.organizationName,
          campaignId: asId(r.campaignId),
          game: r.game,
          status: r.status,
          outcome: r.outcome,
          prizeName: r.prizeName,
          voucherValue:
            r.voucherValue === null
              ? null
              : Money.of(r.voucherValue.amount, r.voucherValue.currency),
          playedAt: r.playedAt,
          createdAt: r.createdAt,
        }),
      ),
    );
  }

  async myWinnings(_userId: UserId, page: UserPageQuery): AsyncResult<Page<MyWinningView>> {
    const rows = await fetchMany(
      this.db.rpc(FN.myWinnings, this.args(page) ?? {}),
      MyWinningSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageOf(
        rows.value.map((r) => ({ ...r, at: r.announcedAt, id: r.winnerId })),
        page.limit,
        (r) => ({
          winnerId: asId(r.winnerId),
          organizationId: asId(r.organizationId),
          organizationName: r.organizationName,
          drawId: r.drawId === null ? null : asId(r.drawId),
          drawName: r.drawName,
          prizeId: asId(r.prizeId),
          prizeName: r.prizeName,
          fulfilmentMethods: r.fulfilmentMethods,
          status: r.status,
          claimDeadline: r.claimDeadline,
          announcedAt: r.announcedAt,
          photoOptIn: r.photoOptIn,
        }),
      ),
    );
  }

  async myLoyalty(
    _userId: UserId,
    organizationId: OrganizationId,
  ): AsyncResult<MyLoyaltyView | null> {
    const row = await fetchOne(
      this.db.rpc(FN.myLoyalty, { p_org: organizationId }),
      MyLoyaltySchema,
    );
    if (!row.ok) return row;
    const v = row.value;
    if (v === null) return ok(null);
    const account = v.account ? toAccountProps(v.account) : null;
    return ok({
      organizationId: asId(v.organizationId),
      customerId: asId<'CustomerId'>(v.customerId),
      balance: account?.balance ?? 0,
      lifetimePoints: account?.lifetimePoints ?? 0,
      tierKey: account?.tierKey ?? null,
      tiers: v.tiers,
      lots: (v.account?.lots ?? []).map(toLot),
      redeemValuePerPoint: Money.of(v.redeemValueMinorPerPoint, v.currency.trim()),
      isActive: v.isActive,
    });
  }
}

/** `engagement_fold_customers` through the service client (the CustomerMerged handler). */
export class SupabaseCustomerMergeFolder implements CustomerMergeFolder {
  constructor(private readonly service: SupabaseLike) {}

  async foldCustomers(
    organizationId: OrganizationId,
    survivorId: CustomerId,
    loserIds: readonly CustomerId[],
    _now: Date,
  ): AsyncResult<MergeFoldReport> {
    const value = await fetchOne(
      this.service.rpc(FN.foldCustomers, {
        p_org: organizationId,
        p_survivor: survivorId,
        p_losers: [...loserIds],
      }),
      z.object({
        accountsFolded: z.number().int(),
        ledgerEntries: z.array(LedgerRowSchema),
        rowsRepointed: z.number().int(),
        referralsRejected: z.number().int(),
        account: AccountRowSchema.nullable(),
      }),
    );
    if (!value.ok) return value;
    const v = value.value;
    return ok({
      accountsFolded: v?.accountsFolded ?? 0,
      ledgerEntries: (v?.ledgerEntries ?? []).map(toLedgerEntry),
      rowsRepointed: v?.rowsRepointed ?? 0,
      referralsRejected: v?.referralsRejected ?? 0,
      account: v?.account ? LoyaltyAccount.rehydrate(toAccountProps(v.account)) : null,
    });
  }
}

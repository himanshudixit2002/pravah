import { ok, type AsyncResult, type OrganizationId, type Page, type UserId } from '@pravah/kernel';
import { type DrawId } from '../../domain/ids';
import { maskName, maskPhone } from '../../domain/masked-identity';
import { type EngagementReadModel } from '../../domain/ports';
import { type DrawProof, type PublishedCommitments } from '../../domain/draw/proof';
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
import { newestFirstPage } from '../cursor';
import { InMemoryEngagementStore } from './store';

/** In-memory mirror of `engagement_draw_public`, `public_winners` and the `engagement_my_*` functions. */
export class InMemoryEngagementReadModel implements EngagementReadModel {
  constructor(private readonly store: InMemoryEngagementStore) {}

  private maskedName(customerId: string): string {
    return maskName(this.store.customers.get(customerId)?.displayName ?? '');
  }

  drawPublic(drawId: DrawId): AsyncResult<DrawPublicView | null> {
    const d = this.store.draws.get(drawId);
    if (!d || d.status === 'draft') return Promise.resolve(ok(null));
    const eligible = [...this.store.entries.values()].filter(
      (e) =>
        e.status === 'eligible' &&
        (e.drawId === d.id ||
          (e.drawId === null &&
            d.status === 'scheduled' &&
            e.campaignId === d.campaignId &&
            e.organizationId === d.organizationId)),
    );
    const results = d.status === 'completed' ? (this.store.results.get(d.id) ?? []) : [];
    const state = this.store.runStates.get(d.id);
    return Promise.resolve(
      ok({
        id: d.id,
        organizationId: d.organizationId,
        organizationName: this.store.organizationName(d.organizationId),
        campaignId: d.campaignId,
        name: d.name,
        description: d.description,
        status: d.status,
        mode: d.mode,
        scheduledAt: d.scheduledAt,
        entriesCloseAt: d.entriesCloseAt,
        entropy: d.entropy,
        seedCommitmentHash: d.seedCommitmentHash,
        committedEntryListHash: d.committedEntryListHash,
        entryListHash: this.store.proofs.get(d.id)?.proof.entryListHash ?? null,
        algorithmVersion: d.algorithmVersion,
        compliance: d.compliance,
        tiers: d.tiers.map((t) => {
          const prize = this.store.prizes.get(t.prizeId);
          return {
            tierNo: t.tierNo,
            name: t.name,
            winnerCount: t.winnerCount,
            prizeId: t.prizeId,
            prizeName: prize?.name ?? '',
            prizeImageFileIds: prize?.imageFileIds ?? [],
          };
        }),
        entryCount: state ? state.participants.length : (d.committedEntryCount ?? eligible.length),
        completedAt: d.completedAt,
        winners: results
          .filter((r) => !r.isAlternate)
          .map((r) => ({
            rank: r.rank,
            tierNo: r.tierNo,
            maskedName: this.maskedName(r.customerId),
          })),
      }),
    );
  }

  drawProof(
    drawId: DrawId,
  ): AsyncResult<{ readonly proof: DrawProof; readonly published: PublishedCommitments } | null> {
    const stored = this.store.proofs.get(drawId);
    const draw = this.store.draws.get(drawId);
    if (!stored || !draw) return Promise.resolve(ok(null));
    return Promise.resolve(
      ok({
        proof: stored.proof,
        published: {
          seedCommitmentHash: draw.seedCommitmentHash,
          committedEntryListHash: draw.committedEntryListHash,
        },
      }),
    );
  }

  winnersWall(query: WallQuery): AsyncResult<Page<WallEntry>> {
    const rows: WallEntry[] = [];
    for (const w of this.store.winners.values()) {
      if (w.status === 'forfeited') continue;
      const draw = w.drawId ? this.store.draws.get(w.drawId) : undefined;
      const play = w.playId ? this.store.plays.get(w.playId) : undefined;
      const campaignId = draw?.campaignId ?? play?.campaignId ?? null;
      if (query.campaignId !== null && campaignId !== query.campaignId) continue;
      if (query.organizationId !== null && w.organizationId !== query.organizationId) continue;
      const customer = this.store.customers.get(w.customerId);
      rows.push({
        winnerId: w.id,
        organizationId: w.organizationId,
        organizationName: this.store.organizationName(w.organizationId),
        campaignId,
        drawId: w.drawId,
        drawName: draw?.name ?? null,
        prizeName: this.store.prizes.get(w.prizeId)?.name ?? '',
        tierNo: w.tierNo,
        maskedName: maskName(customer?.displayName ?? ''),
        maskedPhone: maskPhone(customer?.phone ?? null),
        announcedAt: w.announcedAt,
        photoFileId: w.photoOptIn ? w.photoFileId : null,
        testimonial: w.photoOptIn ? w.testimonial : null,
      });
    }
    return Promise.resolve(
      newestFirstPage(rows, query.limit, query.cursor, (r) => ({
        at: r.announcedAt,
        id: r.winnerId,
      })),
    );
  }

  private mine(userId: UserId): Set<string> {
    return new Set(this.store.customersOfUser(userId).map((c) => c.customerId));
  }

  myEntries(userId: UserId, page: UserPageQuery): AsyncResult<Page<MyEntryView>> {
    const mine = this.mine(userId);
    const rows: MyEntryView[] = [...this.store.entries.values()]
      .filter((e) => mine.has(e.customerId))
      .map((e) => {
        const draw = e.drawId ? this.store.draws.get(e.drawId) : undefined;
        return {
          entryId: e.id,
          organizationId: e.organizationId,
          organizationName: this.store.organizationName(e.organizationId),
          campaignId: e.campaignId,
          drawId: e.drawId,
          drawName: draw?.name ?? null,
          drawStatus: draw?.status ?? null,
          scheduledAt: draw?.scheduledAt ?? null,
          source: e.source,
          weight: e.weight,
          status: e.status,
          ineligibleReason: e.ineligibleReason,
          createdAt: e.createdAt,
        };
      });
    return Promise.resolve(
      newestFirstPage(rows, page.limit, page.cursor, (r) => ({ at: r.createdAt, id: r.entryId })),
    );
  }

  myPlays(userId: UserId, page: UserPageQuery): AsyncResult<Page<MyPlayView>> {
    const mine = this.mine(userId);
    const rows: MyPlayView[] = [...this.store.plays.values()]
      .filter((p) => mine.has(p.customerId))
      .map((p) => ({
        playId: p.id,
        organizationId: p.organizationId,
        organizationName: this.store.organizationName(p.organizationId),
        campaignId: p.campaignId,
        game: p.game,
        status: p.status,
        outcome: p.outcome,
        prizeName: p.prizeId ? (this.store.prizes.get(p.prizeId)?.name ?? null) : null,
        voucherValue: p.voucherValue,
        playedAt: p.playedAt,
        createdAt: p.createdAt,
      }));
    return Promise.resolve(
      newestFirstPage(rows, page.limit, page.cursor, (r) => ({ at: r.createdAt, id: r.playId })),
    );
  }

  myWinnings(userId: UserId, page: UserPageQuery): AsyncResult<Page<MyWinningView>> {
    const mine = this.mine(userId);
    const rows: MyWinningView[] = [...this.store.winners.values()]
      .filter((w) => mine.has(w.customerId))
      .map((w) => {
        const prize = this.store.prizes.get(w.prizeId);
        return {
          winnerId: w.id,
          organizationId: w.organizationId,
          organizationName: this.store.organizationName(w.organizationId),
          drawId: w.drawId,
          drawName: w.drawId ? (this.store.draws.get(w.drawId)?.name ?? null) : null,
          prizeId: w.prizeId,
          prizeName: prize?.name ?? '',
          fulfilmentMethods: prize?.fulfilmentMethods ?? [],
          status: w.status,
          claimDeadline: w.claimDeadline,
          announcedAt: w.announcedAt,
          photoOptIn: w.photoOptIn,
        };
      });
    return Promise.resolve(
      newestFirstPage(rows, page.limit, page.cursor, (r) => ({
        at: r.announcedAt,
        id: r.winnerId,
      })),
    );
  }

  myLoyalty(userId: UserId, organizationId: OrganizationId): AsyncResult<MyLoyaltyView | null> {
    const customer = this.store
      .customersOfUser(userId)
      .find((c) => c.organizationId === organizationId);
    const program = this.store.programs.get(organizationId);
    if (!customer || !program) return Promise.resolve(ok(null));
    const account = this.store.accounts.get(
      InMemoryEngagementStore.key(organizationId, customer.customerId),
    );
    return Promise.resolve(
      ok({
        organizationId,
        customerId: customer.customerId,
        balance: account?.balance ?? 0,
        lifetimePoints: account?.lifetimePoints ?? 0,
        tierKey: account?.tierKey ?? null,
        tiers: program.tiers,
        lots: account?.lots ?? [],
        redeemValuePerPoint: program.redeemValuePerPoint,
        isActive: program.isActive,
      }),
    );
  }
}

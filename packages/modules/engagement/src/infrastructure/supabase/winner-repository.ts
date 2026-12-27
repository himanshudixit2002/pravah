import { CommonErrors, asId, err, ok, type AsyncResult, type Page } from '@pravah/kernel';
import { z } from 'zod';
import { type WinnerId } from '../../domain/ids';
import {
  type AlternateCandidate,
  type WinnerForfeit,
  type WinnerListQuery,
  type WinnerRepository,
} from '../../domain/ports';
import { Winner } from '../../domain/winner';
import { cursorOf, parseCursor } from '../cursor';
import {
  ENGAGEMENT_FUNCTIONS as FN,
  ENGAGEMENT_TABLES as T,
  fetchMany,
  fetchOne,
  type SupabaseLike,
  type SupabaseResponse,
} from './client';
import { WinnerRowSchema, toWinnerProps } from './rows';

/** Winners: every transition is a SQL function that re-checks state, permission and ownership. */
export class SupabaseWinnerRepository implements WinnerRepository {
  constructor(private readonly session: SupabaseLike) {}

  private async winner(query: PromiseLike<SupabaseResponse>): AsyncResult<Winner> {
    const row = await fetchOne(query, WinnerRowSchema);
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.NotFound({ record: 'winner' }))
      : ok(Winner.rehydrate(toWinnerProps(row.value)));
  }

  async findById(id: WinnerId): AsyncResult<Winner | null> {
    const row = await fetchOne(
      this.session.from(T.winners).select('*').eq('id', id).maybeSingle(),
      WinnerRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Winner.rehydrate(toWinnerProps(row.value)));
  }

  claim(winner: Winner, expectedVersion: number): AsyncResult<Winner> {
    return this.winner(
      this.session.rpc(FN.claimPrize, {
        p_winner_id: winner.id,
        p_claim: winner.snapshot().claim,
        p_expected_version: expectedVersion,
      }),
    );
  }

  verify(winner: Winner, expectedVersion: number): AsyncResult<Winner> {
    return this.winner(
      this.session.rpc(FN.verifyWinner, {
        p_winner_id: winner.id,
        p_expected_version: expectedVersion,
      }),
    );
  }

  startFulfilment(winner: Winner, expectedVersion: number): AsyncResult<Winner> {
    return this.winner(
      this.session.rpc(FN.startFulfilment, {
        p_winner_id: winner.id,
        p_details: winner.snapshot().fulfilment ?? {},
        p_expected_version: expectedVersion,
      }),
    );
  }

  markDelivered(winner: Winner, expectedVersion: number): AsyncResult<Winner> {
    return this.winner(
      this.session.rpc(FN.markDelivered, {
        p_winner_id: winner.id,
        p_expected_version: expectedVersion,
      }),
    );
  }

  setPublicity(winner: Winner, expectedVersion: number): AsyncResult<Winner> {
    const w = winner.snapshot();
    return this.winner(
      this.session.rpc(FN.setWinnerPublicity, {
        p_winner_id: winner.id,
        p_opt_in: w.photoOptIn,
        p_photo_file_id: w.photoFileId,
        p_testimonial: w.testimonial,
        p_expected_version: expectedVersion,
      }),
    );
  }

  async nextAlternate(winner: Winner): AsyncResult<AlternateCandidate | null> {
    const w = winner.snapshot();
    if (w.drawId === null) return ok(null);
    const results = await fetchMany(
      this.session
        .from(T.results)
        .select('winner_id, customer_id, rank')
        .eq('draw_id', w.drawId)
        .eq('tier_no', w.tierNo)
        .eq('is_alternate', true)
        .order('rank'),
      z.object({ winner_id: z.string(), customer_id: z.string(), rank: z.number().int() }),
    );
    if (!results.ok) return results;
    const promoted = await fetchMany(
      this.session
        .from(T.winners)
        .select('id')
        .in(
          'id',
          results.value.map((r) => r.winner_id),
        ),
      z.object({ id: z.string() }),
    );
    if (!promoted.ok) return promoted;
    const taken = new Set(promoted.value.map((p) => p.id));
    const next = results.value.find((r) => !taken.has(r.winner_id));
    return ok(
      next
        ? { winnerId: asId(next.winner_id), customerId: asId(next.customer_id), rank: next.rank }
        : null,
    );
  }

  async forfeit(forfeit: WinnerForfeit, expectedVersion: number): AsyncResult<WinnerForfeit> {
    const result = await fetchOne(
      this.session.rpc(FN.forfeitWinner, {
        p_winner_id: forfeit.forfeited.id,
        p_reason: forfeit.reason,
        p_detail: forfeit.forfeited.snapshot().forfeitReason,
        p_replacement_id: forfeit.replacement?.id ?? null,
        p_expected_version: expectedVersion,
      }),
      z.object({ forfeited: WinnerRowSchema, replacement: WinnerRowSchema.nullable() }),
    );
    if (!result.ok) return result;
    if (result.value === null)
      return err(CommonErrors.Unexpected({ reason: 'no forfeit returned' }));
    const r = result.value;
    return ok({
      forfeited: Winner.rehydrate(toWinnerProps(r.forfeited)),
      replacement: r.replacement === null ? null : Winner.rehydrate(toWinnerProps(r.replacement)),
      reason: forfeit.reason,
    });
  }

  async listExpired(now: Date, limit: number): AsyncResult<Winner[]> {
    const rows = await fetchMany(
      this.session
        .from(T.winners)
        .select('*')
        .in('status', ['notified', 'verified'])
        .order('claim_deadline')
        .limit(limit * 2),
      WinnerRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      rows.value
        .filter((w) => w.claim_deadline.getTime() < now.getTime())
        .slice(0, limit)
        .map((w) => Winner.rehydrate(toWinnerProps(w))),
    );
  }

  async list(query: WinnerListQuery): AsyncResult<Page<Winner>> {
    const cursor = parseCursor(query.page.cursor);
    if (!cursor.ok) return cursor;
    let q = this.session.from(T.winners).select('*').eq('organization_id', query.organizationId);
    if (query.drawId !== undefined) q = q.eq('draw_id', query.drawId);
    if (query.status !== undefined) q = q.eq('status', query.status);
    if (cursor.value)
      q = q.or(
        `announced_at.lt.${cursor.value.at},and(announced_at.eq.${cursor.value.at},id.lt.${cursor.value.id})`,
      );
    const rows = await fetchMany(
      q
        .order('announced_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(query.page.limit + 1),
      WinnerRowSchema,
    );
    if (!rows.ok) return rows;
    const items = rows.value
      .slice(0, query.page.limit)
      .map((w) => Winner.rehydrate(toWinnerProps(w)));
    const last = items[items.length - 1];
    return ok({
      items,
      nextCursor:
        rows.value.length > query.page.limit && last
          ? cursorOf(last.snapshot().announcedAt, last.id)
          : null,
    });
  }
}

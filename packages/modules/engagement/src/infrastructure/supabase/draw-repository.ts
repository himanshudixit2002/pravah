import {
  CommonErrors,
  asId,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { z } from 'zod';
import { Draw, type DrawResultRow } from '../../domain/draw/draw';
import { type DrawEntryId, type DrawId, type InvoiceId } from '../../domain/ids';
import {
  type DrawCompletion,
  type DrawListQuery,
  type DrawRepository,
  type DrawRunState,
  type DrawSecretVault,
} from '../../domain/ports';
import { cursorOf, parseCursor } from '../cursor';
import {
  ENGAGEMENT_FUNCTIONS as FN,
  ENGAGEMENT_TABLES as T,
  fetchMany,
  fetchOne,
  type SupabaseLike,
  type SupabaseResponse,
} from './client';
import {
  DrawRowSchema,
  ResultRowSchema,
  RunStateSchema,
  TierRowSchema,
  drawToSaveJson,
  tierFromRow,
  toDrawProps,
  toResultRow,
} from './rows';

/**
 * Draws. Members call the RLS-bound session client (save, commit, start, cancel check the permission in
 * SQL); the seed write and the run go through the service client (`schedule`, `complete`).
 */
export class SupabaseDrawRepository implements DrawRepository {
  constructor(
    private readonly session: SupabaseLike,
    private readonly service: SupabaseLike,
  ) {}

  private async draw(query: PromiseLike<SupabaseResponse>): AsyncResult<Draw> {
    const row = await fetchOne(query, DrawRowSchema);
    if (!row.ok) return row;
    if (row.value === null) return err(CommonErrors.NotFound({ record: 'draw' }));
    return ok(Draw.rehydrate(toDrawProps(row.value)));
  }

  async insert(draw: Draw): AsyncResult<void> {
    const saved = await this.draw(
      this.session.rpc(FN.saveDraw, {
        p_org: draw.organizationId,
        p_draw: drawToSaveJson(draw),
        p_expected_version: 0,
      }),
    );
    return saved.ok ? ok() : saved;
  }

  async findById(organizationId: OrganizationId, id: DrawId): AsyncResult<Draw | null> {
    const row = await fetchOne(
      this.session
        .from(T.draws)
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      DrawRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null) return ok(null);
    const tiers = await fetchMany(
      this.session.from(T.tiers).select('*').eq('draw_id', id),
      TierRowSchema,
    );
    if (!tiers.ok) return tiers;
    return ok(Draw.rehydrate(toDrawProps(row.value, tiers.value.map(tierFromRow))));
  }

  save(draw: Draw, expectedVersion: number): AsyncResult<Draw> {
    return this.draw(
      this.session.rpc(FN.saveDraw, {
        p_org: draw.organizationId,
        p_draw: drawToSaveJson(draw),
        p_expected_version: expectedVersion,
      }),
    );
  }

  schedule(draw: Draw, seed: string, expectedVersion: number): AsyncResult<Draw> {
    return this.draw(
      this.service.rpc(FN.scheduleDraw, {
        p_draw_id: draw.id,
        p_seed: seed,
        p_seed_commitment: draw.seedCommitmentHash,
        p_expected_version: expectedVersion,
      }),
    );
  }

  commit(draw: Draw, entryIds: readonly DrawEntryId[], expectedVersion: number): AsyncResult<Draw> {
    return this.draw(
      this.session.rpc(FN.commitDraw, {
        p_draw_id: draw.id,
        p_entry_ids: [...entryIds],
        p_entry_list_hash: draw.committedEntryListHash,
        p_expected_version: expectedVersion,
      }),
    );
  }

  async start(
    draw: Draw,
    voidedInvoiceIds: readonly InvoiceId[],
    expectedVersion: number,
  ): AsyncResult<{ readonly draw: Draw; readonly state: DrawRunState }> {
    const state = await fetchOne(
      this.session.rpc(FN.startDraw, {
        p_draw_id: draw.id,
        p_voided_invoice_ids: [...voidedInvoiceIds],
        p_expected_version: expectedVersion,
      }),
      RunStateSchema,
    );
    if (!state.ok) return state;
    if (state.value === null) return err(CommonErrors.Unexpected({ reason: 'no run state' }));
    const s = state.value;
    const participant = (p: {
      entryId: string;
      customerId: string;
      participantKey: string;
      weight: number;
    }) => ({
      entryId: asId<'DrawEntryId'>(p.entryId),
      customerId: asId<'CustomerId'>(p.customerId),
      participantKey: p.participantKey,
      weight: p.weight,
    });
    return ok({
      draw: Draw.rehydrate(toDrawProps(s.draw)),
      state: {
        participants: s.participants.map(participant),
        excluded: s.excluded.map((e) => ({ ...participant(e), reason: e.reason })),
      },
    });
  }

  complete(draw: Draw, completion: DrawCompletion): AsyncResult<Draw> {
    return this.draw(
      this.service.rpc(FN.runDraw, {
        p_draw_id: draw.id,
        p_seed: completion.seed,
        p_entropy: completion.proof.entropy,
        p_results: completion.results.map((r) => ({ ...r })),
        p_proof: completion.proof,
      }),
    );
  }

  cancel(draw: Draw, expectedVersion: number): AsyncResult<Draw> {
    return this.draw(
      this.session.rpc(FN.cancelDraw, {
        p_draw_id: draw.id,
        p_reason: draw.snapshot().cancelReason,
        p_expected_version: expectedVersion,
      }),
    );
  }

  async list(query: DrawListQuery): AsyncResult<Page<Draw>> {
    const cursor = parseCursor(query.page.cursor);
    if (!cursor.ok) return cursor;
    let q = this.session.from(T.draws).select('*').eq('organization_id', query.organizationId);
    if (query.status !== undefined) q = q.eq('status', query.status);
    if (query.campaignId !== undefined) q = q.eq('campaign_id', query.campaignId);
    if (cursor.value)
      q = q.or(
        `created_at.lt.${cursor.value.at},and(created_at.eq.${cursor.value.at},id.lt.${cursor.value.id})`,
      );
    const rows = await fetchMany(
      q
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(query.page.limit + 1),
      DrawRowSchema,
    );
    if (!rows.ok) return rows;
    const items = rows.value.slice(0, query.page.limit).map((r) => Draw.rehydrate(toDrawProps(r)));
    const last = items[items.length - 1];
    return ok({
      items,
      nextCursor:
        rows.value.length > query.page.limit && last
          ? cursorOf(last.snapshot().createdAt, last.id)
          : null,
    });
  }

  async listDue(now: Date, limit: number): AsyncResult<Draw[]> {
    const rows = await fetchMany(
      this.service
        .from(T.draws)
        .select('*')
        .in('status', ['scheduled', 'committed', 'running'])
        .order('scheduled_at')
        .limit(limit * 4),
      DrawRowSchema,
    );
    if (!rows.ok) return rows;
    const due = rows.value.filter(
      (d) =>
        (d.status === 'scheduled' && d.entries_close_at.getTime() <= now.getTime()) ||
        (d.status === 'committed' &&
          d.mode === 'scheduled' &&
          d.scheduled_at.getTime() <= now.getTime()) ||
        d.status === 'running',
    );
    const draws: Draw[] = [];
    for (const row of due.slice(0, limit)) {
      const tiers = await fetchMany(
        this.service.from(T.tiers).select('*').eq('draw_id', row.id),
        TierRowSchema,
      );
      if (!tiers.ok) return tiers;
      draws.push(Draw.rehydrate(toDrawProps(row, tiers.value.map(tierFromRow))));
    }
    return ok(draws);
  }

  async results(organizationId: OrganizationId, drawId: DrawId): AsyncResult<DrawResultRow[]> {
    const rows = await fetchMany(
      this.session
        .from(T.results)
        .select('*')
        .eq('organization_id', organizationId)
        .eq('draw_id', drawId)
        .order('rank'),
      ResultRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toResultRow));
  }
}

/** `engagement_draw_secret` through the service client: refused until the draw runs. */
export class SupabaseDrawSecretVault implements DrawSecretVault {
  constructor(private readonly service: SupabaseLike) {}

  async reveal(drawId: DrawId): AsyncResult<string> {
    const seed = await fetchOne(this.service.rpc(FN.drawSecret, { p_draw_id: drawId }), z.string());
    if (!seed.ok) return seed;
    return seed.value === null ? err(CommonErrors.NotFound({ drawId })) : ok(seed.value);
  }
}

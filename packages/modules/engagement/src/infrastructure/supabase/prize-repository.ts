import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { type PrizeId } from '../../domain/ids';
import { type PrizeListQuery, type PrizeRepository } from '../../domain/ports';
import { Prize } from '../../domain/prize';
import { cursorOf, parseCursor } from '../cursor';
import {
  ENGAGEMENT_FUNCTIONS as FN,
  ENGAGEMENT_TABLES as T,
  execute,
  fetchMany,
  fetchOne,
  type SupabaseLike,
} from './client';
import { PrizeRowSchema, prizeColumns, toPrizeProps } from './rows';

/** Prize catalog over RLS (catalog fields) and `engagement_adjust_prize_stock` (stock). */
export class SupabasePrizeRepository implements PrizeRepository {
  constructor(private readonly db: SupabaseLike) {}

  async insert(prize: Prize): AsyncResult<void> {
    const p = prize.snapshot();
    const r = await execute(
      this.db
        .from(T.prizes)
        .insert({
          id: p.id,
          organization_id: p.organizationId,
          stock: p.stock,
          ...prizeColumns(p),
        }),
    );
    return r.ok ? ok() : r;
  }

  async findById(organizationId: OrganizationId, id: PrizeId): AsyncResult<Prize | null> {
    const row = await fetchOne(
      this.db
        .from(T.prizes)
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .is('deleted_at', null)
        .maybeSingle(),
      PrizeRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Prize.rehydrate(toPrizeProps(row.value)));
  }

  async findByIds(organizationId: OrganizationId, ids: readonly PrizeId[]): AsyncResult<Prize[]> {
    if (ids.length === 0) return ok([]);
    const rows = await fetchMany(
      this.db
        .from(T.prizes)
        .select('*')
        .eq('organization_id', organizationId)
        .in('id', ids)
        .is('deleted_at', null),
      PrizeRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map((r) => Prize.rehydrate(toPrizeProps(r))));
  }

  async save(prize: Prize, expectedVersion: number): AsyncResult<Prize> {
    const row = await fetchOne(
      this.db
        .from(T.prizes)
        .update(prizeColumns(prize.snapshot()))
        .eq('id', prize.id)
        .eq('organization_id', prize.organizationId)
        .eq('version', expectedVersion)
        .select('*')
        .maybeSingle(),
      PrizeRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(CommonErrors.Conflict({ record: 'prize', expected: expectedVersion }));
    return ok(Prize.rehydrate(toPrizeProps(row.value)));
  }

  async adjustStock(
    organizationId: OrganizationId,
    id: PrizeId,
    delta: number,
    reason: string,
  ): AsyncResult<Prize> {
    const row = await fetchOne(
      this.db.rpc(FN.adjustPrizeStock, {
        p_org: organizationId,
        p_prize_id: id,
        p_delta: delta,
        p_reason: reason,
      }),
      PrizeRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null) return err(CommonErrors.Unexpected({ reason: 'no prize returned' }));
    return ok(Prize.rehydrate(toPrizeProps(row.value)));
  }

  async list(query: PrizeListQuery): AsyncResult<Page<Prize>> {
    const cursor = parseCursor(query.page.cursor);
    if (!cursor.ok) return cursor;
    let q = this.db
      .from(T.prizes)
      .select('*')
      .eq('organization_id', query.organizationId)
      .is('deleted_at', null);
    if (!query.includeInactive) q = q.eq('is_active', true);
    if (cursor.value) {
      q = q.or(
        `created_at.lt.${cursor.value.at},and(created_at.eq.${cursor.value.at},id.lt.${cursor.value.id})`,
      );
    }
    const rows = await fetchMany(
      q
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(query.page.limit + 1),
      PrizeRowSchema,
    );
    if (!rows.ok) return rows;
    const items = rows.value
      .slice(0, query.page.limit)
      .map((r) => Prize.rehydrate(toPrizeProps(r)));
    const last = items[items.length - 1];
    return ok({
      items,
      nextCursor:
        rows.value.length > query.page.limit && last
          ? cursorOf(last.snapshot().createdAt, last.id)
          : null,
    });
  }
}

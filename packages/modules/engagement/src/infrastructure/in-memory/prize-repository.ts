import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { EngagementErrors } from '../../domain/errors';
import { type PrizeId } from '../../domain/ids';
import { type PrizeListQuery, type PrizeRepository } from '../../domain/ports';
import { Prize } from '../../domain/prize';
import { newestFirstPage } from '../cursor';
import { type InMemoryEngagementStore } from './store';

export class InMemoryPrizeRepository implements PrizeRepository {
  constructor(private readonly store: InMemoryEngagementStore) {}

  insert(prize: Prize): AsyncResult<void> {
    if (this.store.prizes.has(prize.id))
      return Promise.resolve(err(CommonErrors.Conflict({ prizeId: prize.id })));
    this.store.prizes.set(prize.id, prize.snapshot());
    return Promise.resolve(ok());
  }

  findById(organizationId: OrganizationId, id: PrizeId): AsyncResult<Prize | null> {
    const row = this.store.prizes.get(id);
    return Promise.resolve(
      ok(
        row?.organizationId === organizationId && row.deletedAt === null
          ? Prize.rehydrate(row)
          : null,
      ),
    );
  }

  findByIds(organizationId: OrganizationId, ids: readonly PrizeId[]): AsyncResult<Prize[]> {
    const rows = ids
      .map((id) => this.store.prizes.get(id))
      .filter((r) => r?.organizationId === organizationId && r.deletedAt === null);
    return Promise.resolve(ok(rows.flatMap((r) => (r ? [Prize.rehydrate(r)] : []))));
  }

  save(prize: Prize, expectedVersion: number): AsyncResult<Prize> {
    const stored = this.store.prizes.get(prize.id);
    if (stored?.organizationId !== prize.organizationId) {
      return Promise.resolve(err(EngagementErrors.PrizeNotFound({ prizeId: prize.id })));
    }
    if (stored.version !== expectedVersion) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'prize',
            actual: stored.version,
            expected: expectedVersion,
          }),
        ),
      );
    }
    // Stock is owned by the atomic stock functions; a catalog edit never overwrites it.
    const next = { ...prize.snapshot(), stock: stored.stock, version: stored.version + 1 };
    this.store.prizes.set(prize.id, next);
    return Promise.resolve(ok(Prize.rehydrate(next)));
  }

  adjustStock(
    organizationId: OrganizationId,
    id: PrizeId,
    delta: number,
    _reason: string,
  ): AsyncResult<Prize> {
    const stored = this.store.prizes.get(id);
    if (stored?.organizationId !== organizationId || stored.deletedAt !== null) {
      return Promise.resolve(err(EngagementErrors.PrizeNotFound({ prizeId: id })));
    }
    if (stored.stock + delta < 0) {
      return Promise.resolve(
        err(EngagementErrors.PrizeStockInsufficient({ prizeId: id, stock: stored.stock })),
      );
    }
    const next = { ...stored, stock: stored.stock + delta, updatedAt: this.store.clock.now() };
    this.store.prizes.set(id, next);
    return Promise.resolve(ok(Prize.rehydrate(next)));
  }

  list(query: PrizeListQuery): AsyncResult<Page<Prize>> {
    const rows = [...this.store.prizes.values()].filter(
      (p) =>
        p.organizationId === query.organizationId &&
        p.deletedAt === null &&
        (query.includeInactive || p.isActive),
    );
    const page = newestFirstPage(rows, query.page.limit, query.page.cursor, (p) => ({
      at: p.createdAt,
      id: p.id,
    }));
    if (!page.ok) return Promise.resolve(page);
    return Promise.resolve(
      ok({
        items: page.value.items.map((p) => Prize.rehydrate(p)),
        nextCursor: page.value.nextCursor,
      }),
    );
  }
}

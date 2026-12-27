import { CommonErrors, err, ok, type AsyncResult, type Page } from '@pravah/kernel';
import { EngagementErrors } from '../../domain/errors';
import { type WinnerId } from '../../domain/ids';
import {
  type AlternateCandidate,
  type WinnerForfeit,
  type WinnerListQuery,
  type WinnerRepository,
} from '../../domain/ports';
import { AWAITING_CLAIM, Winner } from '../../domain/winner';
import { newestFirstPage } from '../cursor';
import { type InMemoryEngagementStore } from './store';

export class InMemoryWinnerRepository implements WinnerRepository {
  constructor(private readonly store: InMemoryEngagementStore) {}

  private update(winner: Winner, expectedVersion: number): AsyncResult<Winner> {
    const stored = this.store.winners.get(winner.id);
    if (!stored)
      return Promise.resolve(err(EngagementErrors.WinnerNotFound({ winnerId: winner.id })));
    if (stored.version !== expectedVersion) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'winner',
            actual: stored.version,
            expected: expectedVersion,
          }),
        ),
      );
    }
    const next = { ...winner.snapshot(), version: stored.version + 1 };
    this.store.winners.set(winner.id, next);
    return Promise.resolve(ok(Winner.rehydrate(next)));
  }

  findById(id: WinnerId): AsyncResult<Winner | null> {
    const row = this.store.winners.get(id);
    return Promise.resolve(ok(row ? Winner.rehydrate(row) : null));
  }

  claim(winner: Winner, expectedVersion: number): AsyncResult<Winner> {
    return this.update(winner, expectedVersion);
  }

  verify(winner: Winner, expectedVersion: number): AsyncResult<Winner> {
    return this.update(winner, expectedVersion);
  }

  startFulfilment(winner: Winner, expectedVersion: number): AsyncResult<Winner> {
    return this.update(winner, expectedVersion);
  }

  markDelivered(winner: Winner, expectedVersion: number): AsyncResult<Winner> {
    return this.update(winner, expectedVersion);
  }

  setPublicity(winner: Winner, expectedVersion: number): AsyncResult<Winner> {
    return this.update(winner, expectedVersion);
  }

  nextAlternate(winner: Winner): AsyncResult<AlternateCandidate | null> {
    const w = winner.snapshot();
    if (w.drawId === null) return Promise.resolve(ok(null));
    const next = (this.store.results.get(w.drawId) ?? [])
      .filter((r) => r.isAlternate && r.tierNo === w.tierNo && !this.store.winners.has(r.winnerId))
      .sort((a, b) => a.rank - b.rank)[0];
    return Promise.resolve(
      ok(
        next
          ? {
              winnerId: next.winnerId,
              customerId: this.store.resolveCustomer(w.organizationId, next.customerId),
              rank: next.rank,
            }
          : null,
      ),
    );
  }

  async forfeit(forfeit: WinnerForfeit, expectedVersion: number): AsyncResult<WinnerForfeit> {
    const alternate = await this.nextAlternate(
      Winner.rehydrate(
        this.store.winners.get(forfeit.forfeited.id) ?? forfeit.forfeited.snapshot(),
      ),
    );
    if (!alternate.ok) return alternate;
    if ((alternate.value?.winnerId ?? null) !== (forfeit.replacement?.id ?? null)) {
      return err(CommonErrors.Conflict({ record: 'winner', reason: 'alternate changed' }));
    }
    const saved = await this.update(forfeit.forfeited, expectedVersion);
    if (!saved.ok) return saved;
    if (forfeit.replacement) {
      this.store.winners.set(forfeit.replacement.id, forfeit.replacement.snapshot());
    } else {
      const prizeId = forfeit.forfeited.snapshot().prizeId;
      const prize = this.store.prizes.get(prizeId);
      if (prize) this.store.prizes.set(prizeId, { ...prize, stock: prize.stock + 1 });
    }
    return ok({ forfeited: saved.value, replacement: forfeit.replacement, reason: forfeit.reason });
  }

  listExpired(now: Date, limit: number): AsyncResult<Winner[]> {
    const rows = [...this.store.winners.values()]
      .filter((w) => AWAITING_CLAIM.includes(w.status) && w.claimDeadline.getTime() < now.getTime())
      .sort((a, b) => a.claimDeadline.getTime() - b.claimDeadline.getTime())
      .slice(0, limit);
    return Promise.resolve(ok(rows.map((w) => Winner.rehydrate(w))));
  }

  list(query: WinnerListQuery): AsyncResult<Page<Winner>> {
    const rows = [...this.store.winners.values()].filter(
      (w) =>
        w.organizationId === query.organizationId &&
        (query.drawId === undefined || w.drawId === query.drawId) &&
        (query.status === undefined || w.status === query.status),
    );
    const page = newestFirstPage(rows, query.page.limit, query.page.cursor, (w) => ({
      at: w.announcedAt,
      id: w.id,
    }));
    if (!page.ok) return Promise.resolve(page);
    return Promise.resolve(
      ok({
        items: page.value.items.map((w) => Winner.rehydrate(w)),
        nextCursor: page.value.nextCursor,
      }),
    );
  }
}

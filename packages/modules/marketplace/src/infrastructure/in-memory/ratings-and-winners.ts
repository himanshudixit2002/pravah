import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type RatingRepository, type WinnerTickerReadModel } from '../../domain/ports';
import {
  averageOf,
  supersedes,
  type RatingAggregate,
  type RatingSnapshot,
} from '../../domain/rating';
import { compareNewestFirst, type WinnerTickerEntry } from '../../domain/winner-ticker';
import { type ProductId } from '../../domain/types';
import { ratingKey, type InMemoryMarketplaceStore } from './store';

/** The announced aggregates in memory, copied onto directory rows and public copies as in SQL. */
export class InMemoryRatingRepository implements RatingRepository {
  constructor(private readonly store: InMemoryMarketplaceStore) {}

  apply(snapshot: RatingSnapshot): AsyncResult<void> {
    const key = ratingKey(snapshot);
    if (!supersedes(snapshot, this.store.ratings.get(key))) return Promise.resolve(ok());
    const rating = {
      ratingAverage: averageOf(snapshot.aggregate),
      ratingCount: snapshot.aggregate.count,
    };
    if (snapshot.subjectType === 'business') {
      this.store.ratings.set(key, snapshot);
      this.store.patchEntry(snapshot.organizationId, rating);
      return Promise.resolve(ok());
    }
    const product = this.store.products.get(snapshot.subjectId as ProductId);
    // a product of another organization is never rated through this one
    if (product && product.organizationId !== snapshot.organizationId) return Promise.resolve(ok());
    this.store.ratings.set(key, snapshot);
    if (product) this.store.products.set(product.productId, { ...product, ...rating });
    return Promise.resolve(ok());
  }

  businessRating(organizationId: OrganizationId): AsyncResult<RatingAggregate> {
    return Promise.resolve(ok(this.store.businessRating(organizationId)));
  }
}

export class InMemoryWinnerTicker implements WinnerTickerReadModel {
  constructor(private readonly store: InMemoryMarketplaceStore) {}

  record(entry: WinnerTickerEntry): AsyncResult<void> {
    if (!this.store.winners.has(entry.winnerId)) this.store.winners.set(entry.winnerId, entry);
    return Promise.resolve(ok());
  }

  recent(options: {
    readonly organizationId?: OrganizationId | undefined;
    readonly limit: number;
  }): AsyncResult<WinnerTickerEntry[]> {
    const entries = [...this.store.winners.values()]
      .filter(
        (w) => options.organizationId === undefined || w.organizationId === options.organizationId,
      )
      .filter((w) => this.store.listedEntry(w.organizationId) !== null)
      .sort(compareNewestFirst);
    return Promise.resolve(ok(entries.slice(0, options.limit)));
  }
}

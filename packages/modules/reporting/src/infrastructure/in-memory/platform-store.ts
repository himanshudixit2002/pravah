import { ok, type AsyncResult } from '@pravah/kernel';
import { type LocalDate } from '../../domain/local-date';
import {
  subscriptionSupersedes,
  totalMrr,
  type PlatformDelta,
  type SubscriptionChange,
} from '../../domain/platform';
import { type ApplyOutcome, type PlatformProjectionStore } from '../../domain/ports';
import { type InMemoryReportingDatabase } from './database';
import { addPlatformDelta } from './platform-row';

const AGGREGATE = { platform: 'platform', subscription: 'subscription' } as const;

/** Mirrors `reporting_apply_platform` and `reporting_apply_subscription`. */
export class InMemoryPlatformProjectionStore implements PlatformProjectionStore {
  constructor(private readonly db: InMemoryReportingDatabase) {}

  applyPlatform(eventId: string, delta: PlatformDelta): AsyncResult<ApplyOutcome> {
    if (this.db.wasApplied(eventId, AGGREGATE.platform)) return Promise.resolve(ok('duplicate'));
    this.db.markApplied(eventId, AGGREGATE.platform);
    this.db.platformDays.set(delta.day, addPlatformDelta(this.db.platformRow(delta.day), delta));
    return Promise.resolve(ok('applied'));
  }

  applySubscription(
    eventId: string,
    change: SubscriptionChange,
    today: LocalDate,
  ): AsyncResult<ApplyOutcome> {
    if (this.db.wasApplied(eventId, AGGREGATE.subscription))
      return Promise.resolve(ok('duplicate'));
    this.db.markApplied(eventId, AGGREGATE.subscription);
    const current = this.db.subscriptions.get(change.organizationId) ?? null;
    if (subscriptionSupersedes(current, change))
      this.db.subscriptions.set(change.organizationId, change);
    const row = this.db.platformRow(today);
    this.db.platformDays.set(today, { ...row, mrr: totalMrr(this.db.subscriptions.values()) });
    return Promise.resolve(ok('applied'));
  }
}

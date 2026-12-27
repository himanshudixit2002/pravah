import { ok, type AsyncResult } from '@pravah/kernel';
import { type VelocityCounter } from '../../domain/ports';
import { type VelocityScope } from '../../domain/types';
import { BUCKET_MS, DAY_BUCKETS, bucketStart, windowStart } from '../../domain/velocity';
import { type InMemoryRewardsStore } from './store';

function bucketKey(scope: VelocityScope, key: string, bucket: number): string {
  return `${scope}:${key}:${bucket}`;
}

/** Adds one hit to the current hourly bucket (the `rewards_velocity` upsert). */
export function hitBucket(store: InMemoryRewardsStore, scope: VelocityScope, key: string, at: Date): void {
  const k = bucketKey(scope, key, bucketStart(at).getTime());
  store.velocity.set(k, (store.velocity.get(k) ?? 0) + 1);
}

/** Hits in the last `buckets` hourly buckets including the current one. */
export function countWindow(store: InMemoryRewardsStore, scope: VelocityScope, key: string, at: Date, buckets: number): number {
  let total = 0;
  for (let t = windowStart(at, buckets).getTime(); t <= bucketStart(at).getTime(); t += BUCKET_MS) {
    total += store.velocity.get(bucketKey(scope, key, t)) ?? 0;
  }
  return total;
}

export class InMemoryVelocityCounter implements VelocityCounter {
  constructor(private readonly store: InMemoryRewardsStore) {}

  hit(scope: VelocityScope, key: string, at: Date): AsyncResult<number> {
    hitBucket(this.store, scope, key, at);
    return Promise.resolve(ok(countWindow(this.store, scope, key, at, DAY_BUCKETS)));
  }

  count(scope: VelocityScope, key: string, at: Date, buckets: number): AsyncResult<number> {
    return Promise.resolve(ok(countWindow(this.store, scope, key, at, buckets)));
  }
}

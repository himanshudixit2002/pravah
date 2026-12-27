import { type VelocityScope } from './types';

/**
 * Velocity counting in hourly buckets: one counter per (scope, key, hour). "Recent" sums the current
 * and the previous bucket (so a burst across the top of the hour still counts together); "last day"
 * sums the 24 most recent buckets. SQL (`rewards_velocity`) keeps the same buckets.
 */
export const RECENT_BUCKETS = 2;
export const BUCKET_MS = 3_600_000;
export const DAY_BUCKETS = 24;

export function bucketStart(at: Date): Date {
  return new Date(Math.floor(at.getTime() / BUCKET_MS) * BUCKET_MS);
}

/** Start of the window covering the last `buckets` hourly buckets including the current one. */
export function windowStart(at: Date, buckets: number): Date {
  return new Date(bucketStart(at).getTime() - (buckets - 1) * BUCKET_MS);
}

export interface VelocityLimits {
  readonly customerPerDay: number;
  readonly devicePerDay: number;
  readonly ipPerDay: number;
}

/** Hard limits: past these a claim is refused outright (`CLAIM_VELOCITY_EXCEEDED`), not just scored. */
export const DEFAULT_VELOCITY_LIMITS: VelocityLimits = {
  customerPerDay: 20,
  devicePerDay: 20,
  ipPerDay: 60,
};

export interface VelocityKey {
  readonly scope: VelocityScope;
  readonly key: string;
}

/** The keys a claim counts against: always the customer, plus device and IP when known. */
export function claimVelocityKeys(
  customerId: string,
  deviceId: string | null,
  ip: string | null,
): readonly VelocityKey[] {
  const keys: VelocityKey[] = [{ scope: 'customer', key: customerId }];
  if (deviceId !== null && deviceId.trim() !== '') keys.push({ scope: 'device', key: deviceId.trim() });
  if (ip !== null && ip.trim() !== '') keys.push({ scope: 'ip', key: ip.trim().toLowerCase() });
  return keys;
}

export function limitFor(scope: VelocityScope, limits: VelocityLimits): number {
  return scope === 'customer' ? limits.customerPerDay : scope === 'device' ? limits.devicePerDay : limits.ipPerDay;
}

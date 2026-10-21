import { err, ok, type OrganizationId, type Result } from '@pravah/kernel';
import { FileErrors } from './errors';
import { type StorageQuotaPolicy } from './ports';

export const GIGABYTE = 1024 * 1024 * 1024;
/** Every plan gets this much until billing-plans exposes a storage limit. */
export const DEFAULT_STORAGE_QUOTA_BYTES = 2 * GIGABYTE;

/** Resolves a plan-specific limit; `undefined` falls back to the default, `null` means unlimited. */
export type StorageQuotaHook = (
  organizationId: OrganizationId,
) => Promise<number | null | undefined>;

export interface StorageQuotaPolicyOptions {
  readonly defaultBytes?: number;
  readonly resolve?: StorageQuotaHook;
}

/**
 * Default policy: a flat quota with a hook for plan-aware limits.
 * TODO(later-storage-quota-entitlement): resolve the limit through `EntitlementService` once
 * billing-plans adds a `storage_bytes` limit key; the hook is where that wiring goes.
 */
export function createStorageQuotaPolicy(
  options: StorageQuotaPolicyOptions = {},
): StorageQuotaPolicy {
  const defaultBytes = options.defaultBytes ?? DEFAULT_STORAGE_QUOTA_BYTES;
  const resolve = options.resolve;
  return {
    async limitBytes(organizationId) {
      if (resolve === undefined) return defaultBytes;
      const resolved = await resolve(organizationId);
      return resolved === undefined ? defaultBytes : resolved;
    },
  };
}

export interface QuotaCheckInput {
  readonly usedBytes: number;
  readonly limitBytes: number | null;
  readonly incomingBytes: number;
}

/** Rejects an upload that would push the organization over its quota. `null` limit means unlimited. */
export function checkQuota(input: QuotaCheckInput): Result<void> {
  if (input.limitBytes === null) return ok();
  if (input.usedBytes + input.incomingBytes > input.limitBytes) {
    return err(
      FileErrors.QuotaExceeded({
        usedBytes: input.usedBytes,
        limitBytes: input.limitBytes,
        incomingBytes: input.incomingBytes,
      }),
    );
  }
  return ok();
}

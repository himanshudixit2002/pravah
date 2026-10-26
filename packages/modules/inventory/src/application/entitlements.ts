import {
  ensureFeature,
  ok,
  type AsyncResult,
  type EntitlementService,
  type OrganizationId,
} from '@pravah/kernel';
import { INVENTORY_FEATURES } from '../domain/types';

/**
 * Plan gates (SPEC "Inventory and POS"): basic stock and adjustments for every plan, transfers and
 * the movements ledger with `inventory.full`, batches, expiry and serial numbers with
 * `inventory.advanced`. Stock that follows a sales, purchase or order document is never gated: the
 * books must stay complete on every plan.
 */
export function ensureBasic(entitlements: EntitlementService, organizationId: OrganizationId) {
  return ensureFeature(entitlements, organizationId, INVENTORY_FEATURES.basic);
}

export function ensureFull(entitlements: EntitlementService, organizationId: OrganizationId) {
  return ensureFeature(entitlements, organizationId, INVENTORY_FEATURES.full);
}

/** Only when the request actually uses batches or serial numbers. */
export function ensureAdvancedIf(
  entitlements: EntitlementService,
  organizationId: OrganizationId,
  usesAdvanced: boolean,
): AsyncResult<void> {
  return usesAdvanced
    ? ensureFeature(entitlements, organizationId, INVENTORY_FEATURES.advanced)
    : Promise.resolve(ok());
}

export function usesBatchesOrSerials(
  lines: readonly {
    readonly batchId?: string | undefined;
    readonly batch?: unknown;
    readonly serialNumbers?: readonly string[] | undefined;
  }[],
): boolean {
  return lines.some(
    (l) => l.batchId !== undefined || l.batch !== undefined || (l.serialNumbers?.length ?? 0) > 0,
  );
}

import {
  err,
  ok,
  requireBranchAccess,
  type ActorContext,
  type AsyncResult,
  type EntitlementService,
  type OrganizationId,
} from '@pravah/kernel';
import { InventoryErrors } from '../domain/errors';
import { type TransferRepository } from '../domain/ports';
import { type Transfer } from '../domain/transfer';
import { type TransferId } from '../domain/types';
import { PERMISSIONS, requireAny } from './access';
import { ensureFull } from './entitlements';

/**
 * Loads a transfer for a write: `inventory.transfer`, the `inventory.full` feature and access to
 * the side of the transfer the action happens at (dispatch and cancel at the source, receipt at
 * the destination). Another organization's transfer is reported as not found.
 */
export async function loadTransferFor(
  deps: { transfers: TransferRepository; entitlements: EntitlementService },
  ctx: ActorContext,
  transferId: TransferId,
  side: 'from' | 'to',
): AsyncResult<{ organizationId: OrganizationId; transfer: Transfer }> {
  const orgId = requireAny(ctx, [PERMISSIONS.transfer]);
  if (!orgId.ok) return orgId;
  const full = await ensureFull(deps.entitlements, orgId.value);
  if (!full.ok) return full;
  const found = await deps.transfers.findById(orgId.value, transferId);
  if (!found.ok) return found;
  if (found.value === null) return err(InventoryErrors.TransferNotFound({ transferId }));
  const location =
    side === 'from' ? found.value.props.fromLocationId : found.value.props.toLocationId;
  const access = requireBranchAccess(ctx, location);
  if (!access.ok) return access;
  return ok({ organizationId: orgId.value, transfer: found.value });
}

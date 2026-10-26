import { asId, ensureFeature, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ExpiringBatchDto } from '../../contracts/dtos';
import {
  GetExpiringBatchesInputSchema,
  type GetExpiringBatchesInput,
} from '../../contracts/queries';
import { isoDate } from '../../domain/batch';
import { INVENTORY_FEATURES } from '../../domain/types';
import { PERMISSIONS, requireAny, requireAt } from '../access';
import { type InventoryDeps } from '../deps';
import { toExpiringBatchDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Batches with stock that expire within `days` (default: the organization's horizon), expired lots
 * first. Plan feature `inventory.advanced`.
 */
export class GetExpiringBatchesQuery {
  constructor(
    private readonly deps: Pick<InventoryDeps, 'batches' | 'settings' | 'entitlements'>,
  ) {}

  async execute(
    input: GetExpiringBatchesInput,
    ctx: ActorContext,
  ): AsyncResult<ExpiringBatchDto[]> {
    const parsed = parseInput(GetExpiringBatchesInputSchema, input);
    if (!parsed.ok) return parsed;
    const { locationId, days } = parsed.value;
    const orgId =
      locationId === undefined
        ? requireAny(ctx, [PERMISSIONS.view])
        : requireAt(ctx, [PERMISSIONS.view], locationId);
    if (!orgId.ok) return orgId;
    const advanced = await ensureFeature(
      this.deps.entitlements,
      orgId.value,
      INVENTORY_FEATURES.advanced,
    );
    if (!advanced.ok) return advanced;
    let horizon = days;
    if (horizon === undefined) {
      const settings = await this.deps.settings.get(orgId.value);
      if (!settings.ok) return settings;
      horizon = settings.value.expiryAlertDays;
    }
    const batches = await this.deps.batches.expiring({
      organizationId: orgId.value,
      days: horizon,
      locationId: locationId === undefined ? null : asId<'BranchId'>(locationId),
      today: isoDate(ctx.clock.now()),
      branchIds: ctx.permissions === '*' ? null : ctx.branchIds,
    });
    return batches.ok ? ok(batches.value.map(toExpiringBatchDto)) : batches;
  }
}

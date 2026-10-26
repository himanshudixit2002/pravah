import { asId, ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type AdjustResultDto } from '../contracts/dtos';
import { AdjustStockInputSchema, type AdjustStockInput } from '../contracts/stock';
import { PERMISSIONS, requireAt } from './access';
import { type InventoryDeps } from './deps';
import { toAdjustResultDto } from './dto';
import { ensureAdvancedIf, ensureBasic, usesBatchesOrSerials } from './entitlements';
import { toAdjustLines } from './mappers';
import { metaFromContext } from './meta';
import { adjustStock } from './stock-service';
import { parseInput } from './validate';

/**
 * Adjusts stock with a reason (`inventory.adjust`): signed deltas, stock-take counts, damage.
 * Publishes `StockAdjusted` per movement and `StockLow` when a position drops to its reorder level.
 */
export class AdjustStockUseCase {
  constructor(
    private readonly deps: Pick<InventoryDeps, 'stock' | 'publisher' | 'ids' | 'entitlements'>,
  ) {}

  async execute(input: AdjustStockInput, ctx: ActorContext): AsyncResult<AdjustResultDto> {
    const signedIn = requireOrganization(ctx);
    if (!signedIn.ok) return signedIn;
    const parsed = parseInput(AdjustStockInputSchema, input);
    if (!parsed.ok) return parsed;
    const orgId = requireAt(ctx, [PERMISSIONS.adjust], parsed.value.locationId);
    if (!orgId.ok) return orgId;
    const basic = await ensureBasic(this.deps.entitlements, orgId.value);
    if (!basic.ok) return basic;
    const advanced = await ensureAdvancedIf(
      this.deps.entitlements,
      orgId.value,
      usesBatchesOrSerials(parsed.value.lines),
    );
    if (!advanced.ok) return advanced;
    const lines = toAdjustLines(parsed.value.lines);
    if (!lines.ok) return lines;
    const outcome = await adjustStock(
      this.deps,
      {
        organizationId: orgId.value,
        locationId: asId<'BranchId'>(parsed.value.locationId),
        lines: lines.value,
        reason: parsed.value.reason,
        idempotencyKey: parsed.value.idempotencyKey ?? null,
      },
      metaFromContext(ctx),
    );
    return outcome.ok ? ok(toAdjustResultDto(outcome.value)) : outcome;
  }
}

import { asId, ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type StockLevelDto } from '../contracts/dtos';
import { SetReorderLevelInputSchema, type SetReorderLevelInput } from '../contracts/stock';
import { PERMISSIONS, requireAt } from './access';
import { type InventoryDeps } from './deps';
import { toStockLevelDto } from './dto';
import { ensureBasic } from './entitlements';
import { scaledOf } from './mappers';
import { metaFromContext } from './meta';
import { setReorderLevel } from './stock-service';
import { parseInput } from './validate';

/**
 * Sets (or clears) the reorder level of a variant at one location; the catalog's level is the
 * default. Re-evaluates the low-stock alert at once, so lowering stock below a new level alerts.
 */
export class SetReorderLevelUseCase {
  constructor(
    private readonly deps: Pick<InventoryDeps, 'stock' | 'publisher' | 'ids' | 'entitlements'>,
  ) {}

  async execute(input: SetReorderLevelInput, ctx: ActorContext): AsyncResult<StockLevelDto> {
    const signedIn = requireOrganization(ctx);
    if (!signedIn.ok) return signedIn;
    const parsed = parseInput(SetReorderLevelInputSchema, input);
    if (!parsed.ok) return parsed;
    const orgId = requireAt(ctx, [PERMISSIONS.adjust], parsed.value.locationId);
    if (!orgId.ok) return orgId;
    const basic = await ensureBasic(this.deps.entitlements, orgId.value);
    if (!basic.ok) return basic;
    const outcome = await setReorderLevel(
      this.deps,
      {
        organizationId: orgId.value,
        variantId: asId<'VariantId'>(parsed.value.variantId),
        locationId: asId<'BranchId'>(parsed.value.locationId),
        reorderLevel:
          parsed.value.reorderLevel === null ? null : scaledOf(parsed.value.reorderLevel),
      },
      metaFromContext(ctx),
    );
    return outcome.ok ? ok(toStockLevelDto(outcome.value.level)) : outcome;
  }
}

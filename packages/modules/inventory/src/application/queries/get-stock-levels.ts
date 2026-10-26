import {
  asId,
  normalizePageRequest,
  ok,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type PageDto } from '../../contracts/common';
import { type StockLevelDto } from '../../contracts/dtos';
import { GetStockLevelsInputSchema, type GetStockLevelsInput } from '../../contracts/queries';
import { PERMISSIONS, requireAt, requireAny } from '../access';
import { type InventoryDeps } from '../deps';
import { toPageDto, toStockLevelDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Stock per location with names, available and reserved quantities and low-stock flags: the
 * stock list, the POS and mobile stock check. Branch-scoped members see their branches only.
 */
export class GetStockLevelsQuery {
  constructor(private readonly deps: Pick<InventoryDeps, 'stock'>) {}

  async execute(
    input: GetStockLevelsInput,
    ctx: ActorContext,
  ): AsyncResult<PageDto<StockLevelDto>> {
    const parsed = parseInput(GetStockLevelsInputSchema, input);
    if (!parsed.ok) return parsed;
    const { locationId, search, lowOnly, variantIds, limit, cursor } = parsed.value;
    const orgId =
      locationId === undefined
        ? requireAny(ctx, [PERMISSIONS.view])
        : requireAt(ctx, [PERMISSIONS.view], locationId);
    if (!orgId.ok) return orgId;
    const page = await this.deps.stock.listLevels({
      organizationId: orgId.value,
      locationId: locationId === undefined ? null : asId<'BranchId'>(locationId),
      search: search ?? null,
      lowOnly: lowOnly ?? false,
      variantIds: variantIds === undefined ? null : variantIds.map((id) => asId<'VariantId'>(id)),
      branchIds: ctx.permissions === '*' ? null : ctx.branchIds,
      page: normalizePageRequest({ limit, cursor }),
    });
    return page.ok ? ok(toPageDto(page.value, toStockLevelDto)) : page;
  }
}

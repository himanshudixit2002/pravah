import {
  asId,
  normalizePageRequest,
  ok,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type PageDto } from '../../contracts/common';
import { type MovementDto } from '../../contracts/dtos';
import { GetMovementsInputSchema, type GetMovementsInput } from '../../contracts/queries';
import { PERMISSIONS, requireAny, requireAt } from '../access';
import { type InventoryDeps } from '../deps';
import { toMovementDto, toPageDto } from '../dto';
import { ensureFull } from '../entitlements';
import { parseInput } from '../validate';

/** The movements ledger, newest first, by keyset `(occurredAt, id)`; plan feature `inventory.full`. */
export class GetMovementsQuery {
  constructor(private readonly deps: Pick<InventoryDeps, 'movements' | 'entitlements'>) {}

  async execute(input: GetMovementsInput, ctx: ActorContext): AsyncResult<PageDto<MovementDto>> {
    const parsed = parseInput(GetMovementsInputSchema, input);
    if (!parsed.ok) return parsed;
    const q = parsed.value;
    const orgId =
      q.locationId === undefined
        ? requireAny(ctx, [PERMISSIONS.view])
        : requireAt(ctx, [PERMISSIONS.view], q.locationId);
    if (!orgId.ok) return orgId;
    const full = await ensureFull(this.deps.entitlements, orgId.value);
    if (!full.ok) return full;
    const page = await this.deps.movements.list({
      organizationId: orgId.value,
      locationId: q.locationId === undefined ? null : asId<'BranchId'>(q.locationId),
      variantId: q.variantId === undefined ? null : asId<'VariantId'>(q.variantId),
      type: q.type ?? null,
      reference:
        q.referenceType === undefined || q.referenceId === undefined
          ? null
          : { type: q.referenceType, id: q.referenceId },
      batchId: q.batchId === undefined ? null : asId<'BatchId'>(q.batchId),
      from: q.from === undefined ? null : new Date(q.from),
      to: q.to === undefined ? null : new Date(q.to),
      branchIds: ctx.permissions === '*' ? null : ctx.branchIds,
      page: normalizePageRequest({ limit: q.limit, cursor: q.cursor }),
    });
    return page.ok ? ok(toPageDto(page.value, toMovementDto)) : page;
  }
}

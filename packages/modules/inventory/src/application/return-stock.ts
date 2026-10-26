import { ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ReturnResultDto } from '../contracts/dtos';
import { ReturnStockInputSchema, type ReturnStockInput } from '../contracts/stock';
import { RETURN_PERMISSIONS, requireAt } from './access';
import { type InventoryDeps } from './deps';
import { optionalLocation } from './location';
import { toReturnResultDto } from './dto';
import { toReturnLines } from './mappers';
import { metaFromContext } from './meta';
import { returnStock } from './stock-service';
import { parseInput } from './validate';

/**
 * Brings issued stock back at the cost it left with (credit notes, voided invoices, order
 * returns). Never more than was issued; idempotent by the return's own reference. Publishes
 * `InventoryReturned`.
 */
export class ReturnStockUseCase {
  constructor(private readonly deps: Pick<InventoryDeps, 'stock' | 'publisher' | 'ids'>) {}

  async execute(input: ReturnStockInput, ctx: ActorContext): AsyncResult<ReturnResultDto> {
    const signedIn = requireOrganization(ctx);
    if (!signedIn.ok) return signedIn;
    const parsed = parseInput(ReturnStockInputSchema, input);
    if (!parsed.ok) return parsed;
    const { reference, original, locationId, lines } = parsed.value;
    const orgId = requireAt(ctx, RETURN_PERMISSIONS[reference.type], locationId);
    if (!orgId.ok) return orgId;
    const outcome = await returnStock(
      this.deps,
      {
        organizationId: orgId.value,
        locationId: optionalLocation(locationId),
        reference,
        original,
        lines: lines === undefined || lines === null ? null : toReturnLines(lines),
      },
      metaFromContext(ctx),
    );
    return outcome.ok ? ok(toReturnResultDto(outcome.value)) : outcome;
  }
}

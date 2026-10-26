import { ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ReservationResultDto } from '../contracts/dtos';
import { ReserveStockInputSchema, type ReserveStockInput } from '../contracts/stock';
import { RESERVATION_PERMISSIONS, requireAt } from './access';
import { type InventoryDeps } from './deps';
import { optionalLocation } from './location';
import { toReservationResultDto } from './dto';
import { toReserveLines } from './mappers';
import { metaFromContext } from './meta';
import { parseInput } from './validate';

/**
 * Holds stock for an order (available = on hand - reserved). Without lines it activates what was
 * staged for the order when it was placed. Idempotent: a reserved order is not reserved twice.
 */
export class ReserveStockUseCase {
  constructor(private readonly deps: Pick<InventoryDeps, 'stock'>) {}

  async execute(input: ReserveStockInput, ctx: ActorContext): AsyncResult<ReservationResultDto> {
    const signedIn = requireOrganization(ctx);
    if (!signedIn.ok) return signedIn;
    const parsed = parseInput(ReserveStockInputSchema, input);
    if (!parsed.ok) return parsed;
    const { reference, locationId, lines, allowNegative } = parsed.value;
    const orgId = requireAt(ctx, RESERVATION_PERMISSIONS[reference.type], locationId);
    if (!orgId.ok) return orgId;
    const outcome = await this.deps.stock.reserve(
      {
        organizationId: orgId.value,
        locationId: optionalLocation(locationId),
        reference,
        lines: lines === undefined || lines === null ? null : toReserveLines(lines),
        allowNegative: allowNegative ?? null,
      },
      metaFromContext(ctx),
    );
    return outcome.ok ? ok(toReservationResultDto(outcome.value)) : outcome;
  }
}

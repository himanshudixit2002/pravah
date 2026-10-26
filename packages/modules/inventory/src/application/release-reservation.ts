import { ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ReservationResultDto } from '../contracts/dtos';
import { ReleaseReservationInputSchema, type ReleaseReservationInput } from '../contracts/stock';
import { RESERVATION_PERMISSIONS, requireAny } from './access';
import { type InventoryDeps } from './deps';
import { toReservationResultDto } from './dto';
import { metaFromContext } from './meta';
import { parseInput } from './validate';

/** Frees every pending or active reservation of an order (cancelled). Releasing twice is a no-op. */
export class ReleaseReservationUseCase {
  constructor(private readonly deps: Pick<InventoryDeps, 'stock'>) {}

  async execute(
    input: ReleaseReservationInput,
    ctx: ActorContext,
  ): AsyncResult<ReservationResultDto> {
    const signedIn = requireOrganization(ctx);
    if (!signedIn.ok) return signedIn;
    const parsed = parseInput(ReleaseReservationInputSchema, input);
    if (!parsed.ok) return parsed;
    const orgId = requireAny(ctx, RESERVATION_PERMISSIONS[parsed.value.reference.type]);
    if (!orgId.ok) return orgId;
    const outcome = await this.deps.stock.release(
      { organizationId: orgId.value, reference: parsed.value.reference },
      metaFromContext(ctx),
    );
    return outcome.ok ? ok(toReservationResultDto(outcome.value)) : outcome;
  }
}

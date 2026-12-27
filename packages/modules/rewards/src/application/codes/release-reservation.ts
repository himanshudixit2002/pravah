import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { PERMISSIONS } from '../../domain/types';
import { ReleaseReservationInputSchema, type ReleaseReservationInput, type ReservationDto } from '../../contracts/codes';
import { metaOf, requireMember } from '../access';
import { type RewardsDeps } from '../deps';
import { toReservationDto } from '../dto';
import { parseInput } from '../validate';

/** Frees a checkout hold when the checkout fails or the cashier removes the code (idempotent). */
export class ReleaseReservationUseCase {
  constructor(private readonly deps: Pick<RewardsDeps, 'redemptions'>) {}

  async execute(input: ReleaseReservationInput, ctx: ActorContext): AsyncResult<ReservationDto> {
    const orgId = requireMember(ctx, PERMISSIONS.voucherRedeem);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ReleaseReservationInputSchema, input);
    if (!parsed.ok) return parsed;
    const released = await this.deps.redemptions.release(orgId.value, asId(parsed.value.reservationId), metaOf(ctx));
    return released.ok ? ok(toReservationDto(released.value)) : released;
  }
}

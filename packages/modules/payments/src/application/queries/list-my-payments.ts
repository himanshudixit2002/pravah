import {
  normalizePageRequest,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type PaymentPageDto } from '../../contracts/dtos';
import { ListMyPaymentsInputSchema } from '../../contracts/inputs';
import { parseInput, type PaymentsDeps } from '../deps';
import { toPageDto, toPaymentDto } from '../dto';

/** Customer side: the signed-in user's payments to every business that linked them. */
export class ListMyPaymentsQuery {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<PaymentPageDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const input = parseInput(ListMyPaymentsInputSchema, raw ?? {});
    if (!input.ok) return input;
    const page = await this.deps.payments.listForCustomer(
      actor.value,
      normalizePageRequest(input.value),
    );
    return page.ok ? ok(toPageDto(page.value, toPaymentDto)) : page;
  }
}

import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type PaymentDto } from '../../contracts/dtos';
import { GetPaymentInputSchema } from '../../contracts/inputs';
import { authorizePaymentAccess, loadPayment } from '../checkout';
import { parseInput, type PaymentsDeps } from '../deps';
import { toPaymentDto } from '../dto';

/** One payment with its refunds, for members who view payments and for the paying customer. */
export class GetPaymentQuery {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<PaymentDto> {
    const input = parseInput(GetPaymentInputSchema, raw);
    if (!input.ok) return input;
    const payment = await loadPayment(this.deps, input.value.paymentId);
    if (!payment.ok) return payment;
    const allowed = await authorizePaymentAccess(this.deps, payment.value, ctx);
    return allowed.ok ? ok(toPaymentDto(payment.value)) : allowed;
  }
}

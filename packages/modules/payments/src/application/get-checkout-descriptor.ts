import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type CheckoutDescriptorDto } from '../contracts/dtos';
import { GetCheckoutDescriptorInputSchema } from '../contracts/inputs';
import { authorizePaymentAccess, describeCheckout, loadPayment } from './checkout';
import { parseInput, type PaymentsDeps } from './deps';
import { toCheckoutDto } from './dto';

/** Re-opens checkout for an order that is still open (created, or failed and being retried). */
export class GetCheckoutDescriptorUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<CheckoutDescriptorDto> {
    const input = parseInput(GetCheckoutDescriptorInputSchema, raw);
    if (!input.ok) return input;
    const payment = await loadPayment(this.deps, input.value.paymentId);
    if (!payment.ok) return payment;
    const allowed = await authorizePaymentAccess(this.deps, payment.value, ctx);
    if (!allowed.ok) return allowed;
    const prefill = input.value.prefill;
    const descriptor = await describeCheckout(this.deps, payment.value, {
      name: prefill?.name ?? null,
      email: prefill?.email ?? null,
      contact: prefill?.contact ?? null,
    });
    return descriptor.ok ? ok(toCheckoutDto(descriptor.value)) : descriptor;
  }
}

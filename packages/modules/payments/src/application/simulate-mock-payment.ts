import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type SimulationResultDto } from '../contracts/dtos';
import { SimulateMockPaymentInputSchema } from '../contracts/inputs';
import { PaymentErrors } from '../domain/errors';
import { isCheckoutOpen } from '../domain/payment-status';
import { systemContext } from './access';
import { authorizePaymentAccess, loadPayment, notesOf } from './checkout';
import { parseInput, type PaymentsDeps } from './deps';
import { toPaymentDto } from './dto';
import { type HandleWebhookUseCase } from './handle-webhook';

/**
 * Development only (env flag plus the mock provider): plays the payer's side of checkout by having
 * the mock gateway sign a `payment.captured` or `payment.failed` webhook, then feeds it through
 * `HandleWebhook` exactly as the webhook endpoint would. Status still moves only through webhooks.
 */
export class SimulateMockPaymentUseCase {
  constructor(
    private readonly deps: PaymentsDeps,
    private readonly handleWebhook: HandleWebhookUseCase,
  ) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<SimulationResultDto> {
    const simulator = this.deps.simulator;
    if (
      !this.deps.config.simulationEnabled ||
      simulator === null ||
      this.deps.gateways.provider !== 'mock'
    ) {
      return err(PaymentErrors.SimulationDisabled());
    }
    const input = parseInput(SimulateMockPaymentInputSchema, raw);
    if (!input.ok) return input;
    const payment = await loadPayment(this.deps, input.value.paymentId);
    if (!payment.ok) return payment;
    const allowed = await authorizePaymentAccess(this.deps, payment.value, ctx);
    if (!allowed.ok) return allowed;
    const p = payment.value.props;
    if (p.gatewayOrderId === null || !isCheckoutOpen(p.status)) {
      return err(PaymentErrors.CheckoutUnavailable({ paymentId: p.id, status: p.status }));
    }
    const webhook = await simulator.simulate({
      gatewayOrderId: p.gatewayOrderId,
      amount: p.amount,
      notes: notesOf(payment.value),
      outcome: input.value.outcome,
      method: input.value.method,
    });
    if (!webhook.ok) return webhook;
    const handled = await this.handleWebhook.execute(
      {
        provider: 'mock',
        rawBody: webhook.value.rawBody,
        signature: webhook.value.signature,
        eventId: webhook.value.eventId,
      },
      systemContext({ ...ctx, organizationId: p.organizationId }),
    );
    if (!handled.ok) return handled;
    const after = await loadPayment(this.deps, p.id);
    if (!after.ok) return after;
    return ok({ webhook: handled.value, payment: toPaymentDto(after.value) });
  }
}

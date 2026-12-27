import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { StartDeliveryInputSchema, type StartDeliveryInput } from '../contracts/commands';
import { type OrderDto } from '../contracts/order-dto';
import { historyDraft } from '../domain/timeline';
import { businessActor, writeMeta } from './access';
import { issueDeliveryOtp } from './delivery-otp';
import { type OrdersFulfillmentDeps } from './deps';
import { toOrderDto } from './dto';
import { businessTransition } from './transition';
import { parseInput } from './validate';

/**
 * Own staff head out with a packed order (the assignee must be an active team member) or a
 * courier's parcel goes out for delivery. For own-staff deliveries the customer gets a delivery
 * OTP when the business uses them; a failed send leaves a note and can be resent.
 */
export class StartDeliveryUseCase {
  constructor(
    private readonly deps: Pick<
      OrdersFulfillmentDeps,
      'orders' | 'settings' | 'otpSender' | 'hasher' | 'random'
    >,
  ) {}

  async execute(input: StartDeliveryInput, ctx: ActorContext): AsyncResult<OrderDto> {
    const parsed = parseInput(StartDeliveryInputSchema, input);
    if (!parsed.ok) return parsed;
    const assignee = parsed.value.assigneeUserId;
    const saved = await businessTransition(this.deps, ctx, parsed.value, (order, actor, now) =>
      order.startDelivery(
        assignee === null ? null : asId<'UserId'>(assignee),
        actor,
        now,
        parsed.value.note,
      ),
    );
    if (!saved.ok) return saved;
    const order = saved.value;
    if (order.props.fulfilment.method !== 'own_delivery') return ok(toOrderDto(order));
    const settings = await this.deps.settings.get(order.props.organizationId);
    if (!settings.ok || !settings.value.deliveryOtp) return ok(toOrderDto(order));
    const meta = writeMeta(ctx, businessActor(ctx));
    const withOtp = await issueDeliveryOtp(this.deps, order, meta);
    if (withOtp.ok) return ok(toOrderDto(withOtp.value));
    await this.deps.orders.addHistory(
      order,
      historyDraft('note', meta.actor, meta.now, {
        fromStatus: order.status,
        toStatus: order.status,
        visibility: 'internal',
        note: 'The delivery OTP could not be sent; resend it',
        meta: { error: withOtp.error.code },
      }),
      meta,
    );
    return ok(toOrderDto(order));
  }
}

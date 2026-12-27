import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { ResendDeliveryOtpInputSchema, type ResendDeliveryOtpInput } from '../contracts/commands';
import { type OrderDto } from '../contracts/order-dto';
import { businessActor, loadOrder, requireMember, writeMeta } from './access';
import { issueDeliveryOtp } from './delivery-otp';
import { PERMISSIONS, type OrdersFulfillmentDeps } from './deps';
import { toOrderDto } from './dto';
import { parseInput } from './validate';

/** A fresh delivery OTP (new code, attempts reset) while the parcel is out and unproven. */
export class ResendDeliveryOtpUseCase {
  constructor(
    private readonly deps: Pick<
      OrdersFulfillmentDeps,
      'orders' | 'settings' | 'otpSender' | 'hasher' | 'random'
    >,
  ) {}

  async execute(input: ResendDeliveryOtpInput, ctx: ActorContext): AsyncResult<OrderDto> {
    const orgId = requireMember(ctx, PERMISSIONS.manage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ResendDeliveryOtpInputSchema, input);
    if (!parsed.ok) return parsed;
    const order = await loadOrder(this.deps.orders, ctx, orgId.value, parsed.value.orderId);
    if (!order.ok) return order;
    const issued = await issueDeliveryOtp(
      this.deps,
      order.value,
      writeMeta(ctx, businessActor(ctx)),
    );
    return issued.ok ? ok(toOrderDto(issued.value)) : issued;
  }
}

import {
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
} from '@pravah/kernel';
import { CaptureProofInputSchema, type CaptureProofInput } from '../contracts/commands';
import { type OrderDto } from '../contracts/order-dto';
import { otpHashInput, type OtpVerdict } from '../domain/delivery-otp';
import { OrderErrors } from '../domain/errors';
import { businessActor, checkVersion, loadOrder, requireMember, writeMeta } from './access';
import { PERMISSIONS, type OrdersFulfillmentDeps } from './deps';
import { toOrderDto } from './dto';
import { parseInput } from './validate';

function otpError(verdict: Exclude<OtpVerdict, 'verified'>, attemptsLeft: number): DomainError {
  switch (verdict) {
    case 'invalid':
      return OrderErrors.OtpInvalid({ attemptsLeft });
    case 'expired':
      return OrderErrors.OtpExpired();
    case 'locked':
      return OrderErrors.OtpLocked();
  }
}

/**
 * Proof of delivery while the parcel is with the deliverer (or at the counter for a pickup): a
 * photo (a file id from the files module) or the OTP the customer received. A wrong OTP counts
 * against the attempts even though the call fails. Publishes `DeliveryProofCaptured`.
 */
export class CaptureProofOfDeliveryUseCase {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders' | 'hasher'>) {}

  async execute(input: CaptureProofInput, ctx: ActorContext): AsyncResult<OrderDto> {
    const orgId = requireMember(ctx, PERMISSIONS.manage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CaptureProofInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadOrder(this.deps.orders, ctx, orgId.value, parsed.value.orderId);
    if (!loaded.ok) return loaded;
    const order = loaded.value;
    const current = checkVersion(order, parsed.value.expectedVersion);
    if (!current.ok) return current;
    const version = order.props.version;
    const meta = writeMeta(ctx, businessActor(ctx));
    if (parsed.value.method === 'photo') {
      const proof = {
        type: 'photo' as const,
        fileId: asId<'FileId'>(parsed.value.fileId),
        capturedAt: meta.now,
        capturedBy: ctx.actorId,
      };
      const captured = order.captureProof(proof);
      if (!captured.ok) return captured;
      const saved = await this.deps.orders.saveProof(order, proof, version, meta);
      return saved.ok ? ok(toOrderDto(saved.value)) : saved;
    }
    const window = order.checkProofWindow();
    if (!window.ok) return window;
    if (order.props.fulfilment.otp === null) return err(OrderErrors.OtpNotIssued());
    const candidate = await this.deps.hasher.sha256Hex(otpHashInput(order.id, parsed.value.otp));
    const outcome = await this.deps.orders.verifyOtp(order, candidate, meta);
    if (!outcome.ok) return outcome;
    if (outcome.value.verdict !== 'verified') {
      return err(otpError(outcome.value.verdict, outcome.value.attemptsLeft));
    }
    return ok(toOrderDto(outcome.value.order));
  }
}

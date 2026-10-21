import {
  asId,
  err,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type DomainError,
} from '@pravah/kernel';
import { type CustomersDeps } from './deps';
import { CustomerErrors } from '../domain/errors';
import { type LinkConfirmOutcome } from '../domain/ports';
import { ConfirmLinkInputSchema, type ConfirmLinkInput, type LinkConfirmDto } from '../contracts';

type RejectionCode = Extract<LinkConfirmOutcome, { status: 'rejected' }>['code'];

const REJECTIONS: Record<RejectionCode, (details: Record<string, unknown>) => DomainError> = {
  LINK_OTP_INVALID: CustomerErrors.LinkOtpInvalid,
  LINK_OTP_EXPIRED: CustomerErrors.LinkOtpExpired,
  LINK_OTP_MAX_ATTEMPTS: CustomerErrors.LinkOtpMaxAttempts,
  LINK_ALREADY_VERIFIED: CustomerErrors.LinkAlreadyVerified,
};

/**
 * Checks the code; on success every live customer row carrying the verified contact, in every
 * organization, is linked to the user and a `CustomerLinked` event is appended per row.
 */
export class ConfirmLinkVerificationUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: ConfirmLinkInput, ctx: ActorContext): AsyncResult<LinkConfirmDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = ConfirmLinkInputSchema.safeParse(rawInput);
    if (!parsed.success) return err(CustomerErrors.LinkOtpInvalid({ reason: 'format' }));
    const outcome = await this.deps.links.confirm(
      asId(parsed.data.verificationId),
      actor.value,
      parsed.data.otp,
      { actorId: actor.value, correlationId: ctx.correlationId },
    );
    if (!outcome.ok) return outcome;
    if (outcome.value.status === 'rejected') {
      const factory = REJECTIONS[outcome.value.code];
      return err(
        factory({
          verificationId: parsed.data.verificationId,
          attemptsRemaining: outcome.value.attemptsRemaining,
        }),
      );
    }
    ctx.logger.info('customer linked', { organizations: outcome.value.linked.length });
    return ok({
      linked: outcome.value.linked.map((l) => ({
        organizationId: l.organizationId,
        customerId: l.customerId,
      })),
    });
  }
}

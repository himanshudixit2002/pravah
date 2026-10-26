import { asId, ok, type ActorContext, type AsyncResult, type UserId } from '@pravah/kernel';
import { type CustomersDeps } from './deps';
import { toLinkVerificationDto } from './dto';
import { type Contact } from '../domain/contact';
import { createLinkVerification, generateOtp, otpHashInput } from '../domain/link-verification';
import { type LinkVerificationDto } from '../contracts';

/**
 * Shared by `StartLinkVerification` and `LinkByInvoiceQr`: mints a code, stores only its salted hash
 * (the repository enforces the rate limit and refuses contacts no business recorded with
 * `LINK_NO_MATCH`) and sends the code to the contact. Runs server-side only: the code must never reach
 * the client that will later type it, which is also why the Supabase adapter stores it through the
 * service-role client (ADR-0074).
 */
export async function startVerification(
  deps: CustomersDeps,
  userId: UserId,
  contact: Contact,
  ctx: ActorContext,
): AsyncResult<LinkVerificationDto> {
  const id = asId<'LinkVerificationId'>(deps.ids.next());
  const otp = generateOtp(deps.random);
  const otpHash = await deps.hasher.sha256Hex(otpHashInput(id, otp));
  const verification = createLinkVerification({
    id,
    userId,
    contact,
    otpHash,
    now: ctx.clock.now(),
    ttlSeconds: deps.config.otpTtlSeconds,
    maxAttempts: deps.config.maxOtpAttempts,
  });
  const started = await deps.links.start(verification);
  if (!started.ok) return started;
  // The stored expiry, which the store caps at OTP_TTL_SECONDS whatever the configuration asked for.
  const sent = await deps.sender.sendOtp({
    contact,
    otp,
    expiresAt: started.value.expiresAt,
    purpose: 'link',
  });
  if (!sent.ok) return sent;
  ctx.logger.info('link verification started', { verificationId: id, contactType: contact.type });
  return ok(toLinkVerificationDto(started.value));
}

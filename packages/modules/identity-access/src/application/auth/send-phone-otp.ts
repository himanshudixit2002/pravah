import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { PhoneOtpInputSchema, type PhoneOtpInput } from '../../contracts/auth';
import { validateInput } from '../../contracts/validate';
import { type AuthGateway } from '../../domain/ports';

/** Sends an SMS (or WhatsApp) OTP; the provider rate-limits per number. */
export class SendPhoneOtpUseCase {
  constructor(private readonly auth: AuthGateway) {}

  async execute(input: PhoneOtpInput, ctx: ActorContext): AsyncResult<void> {
    const parsed = validateInput(PhoneOtpInputSchema, input);
    if (!parsed.ok) return parsed;
    const sent = await this.auth.sendPhoneOtp(parsed.value);
    if (!sent.ok) ctx.logger.warn('phone otp not sent', { code: sent.error.code });
    return sent;
  }
}

import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { MagicLinkInputSchema, type MagicLinkInput } from '../../contracts/auth';
import { validateInput } from '../../contracts/validate';
import { type AuthGateway } from '../../domain/ports';

/** Sends a sign-in link. Always answers ok for a valid address so account existence is not leaked. */
export class SendMagicLinkUseCase {
  constructor(private readonly auth: AuthGateway) {}

  async execute(input: MagicLinkInput, ctx: ActorContext): AsyncResult<void> {
    const parsed = validateInput(MagicLinkInputSchema, input);
    if (!parsed.ok) return parsed;
    const sent = await this.auth.sendMagicLink(parsed.value);
    if (!sent.ok) ctx.logger.warn('magic link not sent', { code: sent.error.code });
    return sent;
  }
}

import { asId, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type CustomersDeps } from './deps';
import { startVerification } from './start-verification';
import { type LinkByInvoiceQrInput, type QrLinkDto } from '../contracts';

/**
 * Used by rewards claims after the sales module verified the invoice QR signature. Links immediately
 * when the invoice's customer contact is one the user already verified; otherwise starts a verification
 * for that contact (the code goes to the contact the business recorded, never to the scanner).
 */
export class LinkByInvoiceQrUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(input: LinkByInvoiceQrInput, ctx: ActorContext): AsyncResult<QrLinkDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const outcome = await this.deps.links.linkByQr(
      actor.value,
      asId(input.customerId),
      'invoice_qr',
      {
        actorId: actor.value,
        correlationId: ctx.correlationId,
      },
    );
    if (!outcome.ok) return outcome;
    const ref = outcome.value.ref;
    if (outcome.value.outcome !== 'verification_required') {
      return ok({
        status: outcome.value.outcome,
        organizationId: ref.organizationId,
        customerId: ref.customerId,
        verification: null,
      });
    }
    const verification = await startVerification(
      this.deps,
      actor.value,
      outcome.value.contact,
      ctx,
    );
    if (!verification.ok) return verification;
    return ok({
      status: 'verification_required',
      organizationId: ref.organizationId,
      customerId: ref.customerId,
      verification: verification.value,
    });
  }
}

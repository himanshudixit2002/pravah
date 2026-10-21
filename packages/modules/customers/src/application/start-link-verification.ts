import { err, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type CustomersDeps } from './deps';
import { startVerification } from './start-verification';
import { parseContact } from '../domain/contact';
import { CustomerErrors } from '../domain/errors';
import { type LinkVerificationDto, type LinkVerificationInput } from '../contracts';

/**
 * Customer side: "a business has my number". If any organization recorded that contact on a live
 * customer row, a one-time code goes to it; nothing about the business is revealed before confirmation.
 * Rate-limited per user (3 starts per hour) by the repository.
 */
export class StartLinkVerificationUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(input: LinkVerificationInput, ctx: ActorContext): AsyncResult<LinkVerificationDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const contact = parseContact(input.contact, input.contactType);
    if (!contact.ok) return contact;
    const exists = await this.deps.links.contactExists(contact.value);
    if (!exists.ok) return exists;
    if (!exists.value) return err(CustomerErrors.LinkNoMatch({ contactType: contact.value.type }));
    return startVerification(this.deps, actor.value, contact.value, ctx);
  }
}

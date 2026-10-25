import { requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type CustomersDeps } from './deps';
import { parseInput } from './parse-input';
import { startVerification } from './start-verification';
import { parseContact } from '../domain/contact';
import {
  LinkVerificationInputSchema,
  type LinkVerificationDto,
  type LinkVerificationInput,
} from '../contracts';

/**
 * Customer side: "a business has my number". If any organization recorded that contact on a live
 * customer row, a one-time code goes to it (`LINK_NO_MATCH` otherwise); nothing about the business is
 * revealed before confirmation. The repository allows 3 starts per user per hour and counts no-match
 * probes too, so nobody can sweep phone numbers to learn who is on the platform.
 */
export class StartLinkVerificationUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(
    rawInput: LinkVerificationInput,
    ctx: ActorContext,
  ): AsyncResult<LinkVerificationDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const input = parseInput(LinkVerificationInputSchema, rawInput);
    if (!input.ok) return input;
    const contact = parseContact(input.value.contact, input.value.contactType);
    if (!contact.ok) return contact;
    return startVerification(this.deps, actor.value, contact.value, ctx);
  }
}

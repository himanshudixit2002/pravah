import { type ListMyLinkedBusinessesUseCase } from '@pravah/customers';
import {
  asId,
  ok,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type CustomerLinkLookup } from '../../domain/ports';

/** The part of customers' `ListMyLinkedBusinessesUseCase` this gateway calls. */
export type LinkedBusinessesSource = Pick<ListMyLinkedBusinessesUseCase, 'execute'>;

/**
 * The reviewer's customer record at a business, through the customers module's public API: the
 * businesses whose record of the signed-in user is linked to their account (verified contact).
 * Runs in the reviewer's own context, so it only ever sees their links.
 */
export class CustomersLinkLookup implements CustomerLinkLookup {
  constructor(private readonly source: LinkedBusinessesSource) {}

  async linkedCustomerId(
    organizationId: OrganizationId,
    reviewerId: UserId,
    ctx: ActorContext,
  ): AsyncResult<CustomerId | null> {
    if (ctx.actorId !== reviewerId) return ok(null);
    const linked = await this.source.execute({}, ctx);
    if (!linked.ok) return linked;
    const match = linked.value
      .filter((b) => b.organizationId === organizationId)
      .sort((a, b) => a.linkedAt.localeCompare(b.linkedAt))[0];
    return ok(match === undefined ? null : asId<'CustomerId'>(match.customerId));
  }
}

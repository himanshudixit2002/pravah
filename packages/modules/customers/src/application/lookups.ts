import {
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type CustomersDeps } from './deps';
import { type CustomerFacts } from '../domain/facts';
import { type SegmentId } from '../domain/types';

/**
 * Worker-side providers other modules compose: rewards asks `getFactsForRewards`, notifications plugs
 * `findUserIds` into its `CustomerUserLookup` port and `findSegmentUserIds` into `SegmentAudienceLookup`.
 * No `ActorContext`: these run with the service role inside event handlers.
 */
export class CustomerFactsProvider {
  constructor(private readonly deps: Pick<CustomersDeps, 'facts'>) {}

  getFactsForRewards(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<CustomerFacts | null> {
    return this.deps.facts.read(organizationId, customerId);
  }
}

export class CustomerLookups {
  constructor(private readonly deps: Pick<CustomersDeps, 'customers' | 'segments'>) {}

  /** customerId -> userId for linked customers; unlinked ones are absent. */
  findUserIds(customerIds: readonly CustomerId[]): AsyncResult<ReadonlyMap<CustomerId, UserId>> {
    return this.deps.customers.findUserIds(customerIds);
  }

  /** Linked users inside a segment, for targeted messages. */
  async findSegmentUserIds(
    organizationId: OrganizationId,
    segmentId: string,
  ): AsyncResult<readonly UserId[]> {
    const members = await this.deps.segments.membersOf(organizationId, segmentId as SegmentId);
    if (!members.ok) return members;
    const users = await this.deps.customers.findUserIds(members.value);
    if (!users.ok) return users;
    return ok([...new Set(users.value.values())]);
  }
}

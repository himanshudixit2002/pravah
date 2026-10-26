import { type CustomerRepository, type SegmentRepository } from '@pravah/customers';
import { asId, ok, type AsyncResult, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type CustomerNameLookup, type TargetedAudienceSource } from '../../domain/ports';
import { type AudienceCandidate } from '../../domain/targeted-message';
import { type SegmentId } from '../../domain/types';

/** A customer's display name through the customers module (the worker's repositories). */
export class CustomersNameLookup implements CustomerNameLookup {
  constructor(private readonly customers: Pick<CustomerRepository, 'findById'>) {}

  async displayName(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<string | null> {
    const found = await this.customers.findById(organizationId, customerId);
    if (!found.ok) return found;
    return ok(found.value?.snapshot().displayName ?? null);
  }
}

/**
 * Segment members with consent and account facts, for the in-memory publish unit of work (the SQL
 * function evaluates the segment with `customers_in_segment` itself).
 */
export class CustomersAudienceSource implements TargetedAudienceSource {
  constructor(
    private readonly segments: Pick<SegmentRepository, 'findById' | 'membersOf'>,
    private readonly customers: Pick<CustomerRepository, 'findByIds'>,
  ) {}

  async candidates(
    organizationId: OrganizationId,
    segmentId: SegmentId,
  ): AsyncResult<AudienceCandidate[] | null> {
    const id = asId<'SegmentId'>(segmentId);
    const segment = await this.segments.findById(organizationId, id);
    if (!segment.ok) return segment;
    if (segment.value === null) return ok(null);
    const members = await this.segments.membersOf(organizationId, id);
    if (!members.ok) return members;
    const customers = await this.customers.findByIds(organizationId, members.value);
    if (!customers.ok) return customers;
    return ok(
      customers.value.map((c) => ({
        customerId: c.id,
        userId: c.userId,
        marketingConsent: c.snapshot().consent.marketing,
      })),
    );
  }
}

import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type SegmentDto } from '../../contracts';
import { requireCustomerAccess } from '../access';
import { PERMISSION_CUSTOMER_VIEW, type CustomersDeps } from '../deps';
import { toSegmentDto } from '../dto';

export class ListSegmentsQuery {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<SegmentDto[]> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_VIEW);
    if (!access.ok) return access;
    const segments = await this.deps.segments.listForOrganization(access.value);
    return segments.ok ? ok(segments.value.map(toSegmentDto)) : segments;
  }
}

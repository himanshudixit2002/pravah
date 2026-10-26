import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { planSuspension } from '../../domain/business';
import {
  SuspendBusinessInputSchema,
  type BusinessSummaryDto,
  type SuspendBusinessInput,
} from '../../contracts/businesses';
import { type PlatformAdminDeps } from '../deps';
import { parseInput } from '../validate';
import { changeBusinessStatus } from './change-business-status';

/**
 * `active -> suspended` with a reason. Members lose access at once (`app.is_member` and friends
 * require an active or onboarding organization), the storefront disappears, and
 * `OrganizationSuspended` goes out; the audit entry is written in the same transaction.
 */
export class SuspendBusinessUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'businesses' | 'publisher' | 'ids'>) {}

  async execute(input: SuspendBusinessInput, ctx: ActorContext): AsyncResult<BusinessSummaryDto> {
    const parsed = parseInput(SuspendBusinessInputSchema, input);
    if (!parsed.ok) return parsed;
    return changeBusinessStatus(this.deps, parsed.value, ctx, planSuspension);
  }
}

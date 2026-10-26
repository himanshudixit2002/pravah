import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { planReactivation } from '../../domain/business';
import {
  ReactivateBusinessInputSchema,
  type BusinessSummaryDto,
  type ReactivateBusinessInput,
} from '../../contracts/businesses';
import { type PlatformAdminDeps } from '../deps';
import { parseInput } from '../validate';
import { changeBusinessStatus } from './change-business-status';

/** `suspended -> active` with the reason the suspension was lifted; `OrganizationReactivated`. */
export class ReactivateBusinessUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'businesses' | 'publisher' | 'ids'>) {}

  async execute(
    input: ReactivateBusinessInput,
    ctx: ActorContext,
  ): AsyncResult<BusinessSummaryDto> {
    const parsed = parseInput(ReactivateBusinessInputSchema, input);
    if (!parsed.ok) return parsed;
    return changeBusinessStatus(this.deps, parsed.value, ctx, planReactivation);
  }
}

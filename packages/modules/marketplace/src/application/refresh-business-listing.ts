import { err, ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  RefreshListingInputSchema,
  type BusinessCardDto,
  type RefreshListingInput,
} from '../contracts/directory';
import { MarketplaceErrors } from '../domain/errors';
import { readPlanFlags, requireListingAccess } from './access';
import { type MarketplaceDeps } from './deps';
import { toBusinessCardDto } from './dto';
import { parseInput } from './validate';

/**
 * Rebuilds one directory row now (after a company profile or branch edit, which raise no event),
 * with the plan flags read fresh. The stale-listings job does the same for every changed business.
 */
export class RefreshBusinessListingUseCase {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'directory' | 'entitlements'>) {}

  async execute(input: RefreshListingInput, ctx: ActorContext): AsyncResult<BusinessCardDto> {
    const parsed = parseInput(RefreshListingInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId = parsed.value.organizationId as OrganizationId;
    const allowed = requireListingAccess(ctx, organizationId);
    if (!allowed.ok) return allowed;
    const plan = await readPlanFlags(this.deps.entitlements, organizationId);
    const entry = await this.deps.directory.refresh(organizationId, { plan });
    if (!entry.ok) return entry;
    if (entry.value === null) return err(MarketplaceErrors.BusinessNotFound({ organizationId }));
    return ok(toBusinessCardDto(entry.value, ctx.clock.now()));
  }
}

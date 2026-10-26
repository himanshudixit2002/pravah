import { err, ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  SetFeaturedInputSchema,
  type BusinessCardDto,
  type SetFeaturedInput,
} from '../contracts/directory';
import { MarketplaceErrors } from '../domain/errors';
import { requirePlatformAdminOrService } from './access';
import { type MarketplaceDeps } from './deps';
import { toBusinessCardDto } from './dto';
import { parseInput } from './validate';

/** Platform curation of the home page's featured businesses (platform admins only). */
export class SetFeaturedBusinessUseCase {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'directory'>) {}

  async execute(input: SetFeaturedInput, ctx: ActorContext): AsyncResult<BusinessCardDto> {
    const allowed = requirePlatformAdminOrService(ctx);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(SetFeaturedInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId = parsed.value.organizationId as OrganizationId;
    const entry = await this.deps.directory.setFeatured(organizationId, parsed.value.featured);
    if (!entry.ok) return entry;
    if (entry.value === null) return err(MarketplaceErrors.BusinessNotFound({ organizationId }));
    return ok(toBusinessCardDto(entry.value, ctx.clock.now()));
  }
}

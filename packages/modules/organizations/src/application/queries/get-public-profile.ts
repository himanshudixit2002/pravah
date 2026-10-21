import { err, ok, type AsyncResult } from '@pravah/kernel';
import { OrganizationErrors } from '../../domain/errors';
import { type PublicProfileDto } from '../../contracts/dtos';
import { SlugInputSchema, type SlugInput } from '../../contracts/inputs';
import { type OrganizationsDeps } from '../deps';
import { toPublicProfileDto } from '../dto';
import { parseInput } from '../validate';

/** Anonymous storefront read: only active organizations, only public columns. */
export class GetPublicProfileQuery {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'organizations'>) {}

  async execute(input: SlugInput): AsyncResult<PublicProfileDto> {
    const parsed = parseInput(SlugInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.organizations.getPublicProfile(parsed.value.slug);
    if (!found.ok) return found;
    if (found.value === null)
      return err(OrganizationErrors.OrganizationNotFound({ slug: parsed.value.slug }));
    return ok(toPublicProfileDto(found.value));
  }
}

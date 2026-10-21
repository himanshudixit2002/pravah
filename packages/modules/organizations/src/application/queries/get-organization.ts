import {
  CommonErrors,
  err,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { OrganizationErrors } from '../../domain/errors';
import { type OrganizationDto } from '../../contracts/dtos';
import { SlugInputSchema, type SlugInput } from '../../contracts/inputs';
import { loadOrganization } from '../access';
import { type OrganizationsDeps } from '../deps';
import { toOrganizationDto } from '../dto';
import { parseInput } from '../validate';

/** The organization of the current context. */
export class GetOrganizationQuery {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'organizations'>) {}

  async execute(ctx: ActorContext): AsyncResult<OrganizationDto> {
    const org = await loadOrganization(this.deps.organizations, ctx);
    return org.ok ? ok(toOrganizationDto(org.value)) : org;
  }
}

/**
 * Resolves the `[orgSlug]` route segment for a signed-in user. Membership is required (platform
 * admins excepted) so a slug cannot be used to probe other tenants' profiles.
 */
export class GetOrganizationBySlugQuery {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'organizations' | 'memberships'>) {}

  async execute(input: SlugInput, ctx: ActorContext): AsyncResult<OrganizationDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(SlugInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.organizations.findBySlug(parsed.value.slug);
    if (!found.ok) return found;
    if (found.value === null)
      return err(OrganizationErrors.OrganizationNotFound({ slug: parsed.value.slug }));
    if (!ctx.isPlatformAdmin) {
      const membership = await this.deps.memberships.findByUser(found.value.id, actor.value);
      if (!membership.ok) return membership;
      if (!membership.value?.isActive) {
        return err(CommonErrors.Forbidden({ reason: 'not a member' }));
      }
    }
    return ok(toOrganizationDto(found.value));
  }
}

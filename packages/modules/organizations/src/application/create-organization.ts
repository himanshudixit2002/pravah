import { asId, err, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { ONBOARDING_STEP_KEYS } from '../domain/onboarding';
import { validateCategoryKeys } from '../domain/organization';
import { defaultSections } from '../domain/settings';
import { Slug } from '../domain/slug';
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN, requireLength } from '../domain/validation';
import { type CreateOrganizationOutput } from '../contracts/dtos';
import { CreateOrganizationInputSchema, type CreateOrganizationInput } from '../contracts/inputs';
import { type OrganizationsDeps } from './deps';
import { toBranchDto, toOrganizationDto } from './dto';
import { publishFrom } from './events';
import { parseInput } from './validate';

/**
 * Registers a tenant: organization + default branch + owner membership + default settings +
 * onboarding checklist, atomically (the Supabase adapter wraps the foundation's
 * `create_organization` function). The caller becomes the owner.
 */
export class CreateOrganizationUseCase {
  constructor(
    private readonly deps: Pick<OrganizationsDeps, 'organizations' | 'publisher' | 'ids'>,
  ) {}

  async execute(
    input: CreateOrganizationInput,
    ctx: ActorContext,
  ): AsyncResult<CreateOrganizationOutput> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(CreateOrganizationInputSchema, input);
    if (!parsed.ok) return parsed;
    const slug = Slug.create(parsed.value.slug);
    if (!slug.ok) return slug;
    const displayName = requireLength(
      'displayName',
      parsed.value.displayName,
      DISPLAY_NAME_MIN,
      DISPLAY_NAME_MAX,
    );
    if (!displayName.ok) return displayName;
    const categories = validateCategoryKeys(parsed.value.categoryKeys);
    if (!categories.ok) return categories;
    const taken = await this.deps.organizations.slugExists(slug.value.value);
    if (!taken.ok) return taken;
    if (taken.value) return err(OrganizationErrors.SlugTaken({ slug: slug.value.value }));

    const created = await this.deps.organizations.create({
      slug: slug.value.value,
      displayName: displayName.value,
      legalName: parsed.value.legalName ?? displayName.value,
      planCode: parsed.value.planCode,
      businessType: parsed.value.businessType,
      categoryKeys: categories.value,
      timezone: parsed.value.timezone,
      stateCode: parsed.value.stateCode,
      ownerUserId: actor.value,
      settings: defaultSections({
        timezone: parsed.value.timezone,
        stateCode: parsed.value.stateCode,
      }),
      onboardingStepKeys: ONBOARDING_STEP_KEYS,
    });
    if (!created.ok) return created;
    const { organization, defaultBranch } = created.value;
    await publishFrom(
      this.deps.publisher,
      this.deps.ids,
      ctx,
      [organization, defaultBranch],
      asId(organization.id),
    );
    return {
      ok: true,
      value: {
        organization: toOrganizationDto(organization),
        defaultBranch: toBranchDto(defaultBranch),
      },
    };
  }
}

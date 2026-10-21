import { ok, requirePermission, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type OrganizationDto } from '../contracts/dtos';
import { UpdateProfileInputSchema, type UpdateProfileInput } from '../contracts/inputs';
import { PERMISSIONS, checkVersion, loadOrganization } from './access';
import { type OrganizationsDeps } from './deps';
import { toOrganizationDto } from './dto';
import { parseInput } from './validate';

/** Edits the company profile (names, story, categories, branding, contact) under optimistic concurrency. */
export class UpdateProfileUseCase {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'organizations'>) {}

  async execute(input: UpdateProfileInput, ctx: ActorContext): AsyncResult<OrganizationDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.manage);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(UpdateProfileInputSchema, input);
    if (!parsed.ok) return parsed;
    const org = await loadOrganization(this.deps.organizations, ctx);
    if (!org.ok) return org;
    const version = checkVersion(org.value.version, parsed.value.expectedVersion, 'organization');
    if (!version.ok) return version;
    const { expectedVersion: _v, ...patch } = parsed.value;
    const updated = org.value.updateProfile(patch);
    if (!updated.ok) return updated;
    const saved = await this.deps.organizations.save(org.value);
    if (!saved.ok) return saved;
    return ok(toOrganizationDto(saved.value));
  }
}

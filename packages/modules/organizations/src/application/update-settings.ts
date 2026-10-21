import {
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { defaultSections, type SettingsSections } from '../domain/settings';
import { validateSection } from '../domain/settings-validation';
import {
  UpdateSettingsInputSchema,
  type SettingsDto,
  type UpdateSettingsInput,
} from '../contracts/settings';
import { PERMISSIONS } from './access';
import { type OrganizationsDeps } from './deps';
import { toSettingsDto } from './dto';
import { parseInput } from './validate';

/**
 * Replaces one settings section. Each section is validated by the domain, then written under
 * optimistic concurrency by `org_update_settings`, which also writes tax, fiscal and locale values
 * through to the organization row.
 */
export class UpdateSettingsUseCase {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'settings'>) {}

  async execute(input: UpdateSettingsInput, ctx: ActorContext): AsyncResult<SettingsDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.manage);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateSettingsInputSchema, input);
    if (!parsed.ok) return parsed;
    const { section, expectedVersion } = parsed.value;
    const valid = validateSection(section, parsed.value.value as SettingsSections[typeof section]);
    if (!valid.ok) return valid;
    const saved = await this.deps.settings.updateSection(
      orgId.value,
      section,
      valid.value,
      expectedVersion,
      defaultSections(),
    );
    if (!saved.ok) return saved;
    return ok(toSettingsDto(saved.value));
  }
}

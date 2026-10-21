import {
  err,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { defaultSections } from '../domain/settings';
import { EmptyInputSchema, type EmptyInput } from '../contracts/common';
import { type SettingsDto } from '../contracts/settings';
import { PERMISSIONS } from './access';
import { type OrganizationsDeps } from './deps';
import { toSettingsDto } from './dto';
import { parseInput } from './validate';

/**
 * Records that the demo data set was loaded (the data itself is seeded by scripts). Loading twice is
 * refused so the seed script cannot duplicate records. Emits nothing.
 */
export class MarkSampleDataLoadedUseCase {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'settings'>) {}

  async execute(input: EmptyInput, ctx: ActorContext): AsyncResult<SettingsDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.manage);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(EmptyInputSchema, input);
    if (!parsed.ok) return parsed;
    const current = await this.deps.settings.get(orgId.value);
    if (!current.ok) return current;
    if (current.value?.sampleDataLoaded) return err(OrganizationErrors.SampleDataAlreadyLoaded());
    const saved = await this.deps.settings.markSampleDataLoaded(
      orgId.value,
      ctx.clock.now(),
      defaultSections(),
    );
    if (!saved.ok) return saved;
    return ok(toSettingsDto(saved.value));
  }
}

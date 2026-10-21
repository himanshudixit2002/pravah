import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  BuildUserExportInputSchema,
  type BuildUserExportInput,
  type UserDataExportDto,
} from '../contracts/data-export';
import { validateInput } from '../contracts/validate';
import { type UserDataExporter } from '../domain/ports';
import { requireSelfOrPlatformAdmin } from './access';

/**
 * Builds the export document synchronously (the worker uses the same query when fulfilling a job).
 * Users export themselves; platform admins may export anyone for a support request.
 */
export class BuildUserExportQuery {
  constructor(private readonly exporter: UserDataExporter) {}

  async execute(input: BuildUserExportInput, ctx: ActorContext): AsyncResult<UserDataExportDto> {
    const parsed = validateInput(BuildUserExportInputSchema, input);
    if (!parsed.ok) return parsed;
    const target = requireSelfOrPlatformAdmin(
      ctx,
      parsed.value.userId === undefined ? undefined : asId<'UserId'>(parsed.value.userId),
    );
    if (!target.ok) return target;
    const built = await this.exporter.build(target.value);
    if (!built.ok) return built;
    return ok({ ...built.value, sections: { ...built.value.sections } });
  }
}

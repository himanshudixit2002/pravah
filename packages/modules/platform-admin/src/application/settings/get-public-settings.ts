import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { DEFAULT_GLOBAL_SETTINGS, PUBLIC_SETTING_FIELDS } from '../../domain/settings';
import { PublicSettingsDtoSchema, type PublicSettingsDto } from '../../contracts/settings';
import { type PlatformAdminDeps } from '../deps';
import { assembleSettings } from './assemble-settings';

/**
 * The public settings (support contacts, default trial length, maintenance banner). Anyone may
 * read them, anonymous visitors included, through `platform_public_settings()`.
 */
export class GetPublicSettingsQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'settings'>) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<PublicSettingsDto> {
    const rows = await this.deps.settings.listPublic();
    if (!rows.ok) return rows;
    const { values } = assembleSettings(rows.value, ctx.logger, PUBLIC_SETTING_FIELDS);
    return ok(
      PublicSettingsDtoSchema.parse({
        supportEmail: values.supportEmail ?? DEFAULT_GLOBAL_SETTINGS.supportEmail,
        supportPhone: values.supportPhone ?? DEFAULT_GLOBAL_SETTINGS.supportPhone,
        defaultTrialDays: values.defaultTrialDays ?? DEFAULT_GLOBAL_SETTINGS.defaultTrialDays,
        maintenance: values.maintenance ?? DEFAULT_GLOBAL_SETTINGS.maintenance,
      }),
    );
  }
}

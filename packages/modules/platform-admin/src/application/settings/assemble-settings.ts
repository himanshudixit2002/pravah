import { type Logger } from '@pravah/kernel';
import {
  DEFAULT_GLOBAL_SETTINGS,
  SETTING_DEFINITIONS,
  type SettingDefinition,
  type SettingField,
  type StoredSetting,
} from '../../domain/settings';
import {
  SETTING_VALUE_SCHEMAS,
  type GlobalSettingsDto,
  type GlobalSettingsValues,
  type SettingMetaDto,
} from '../../contracts/settings';

/** The value of one setting: the stored row when it parses, otherwise the default. */
function valueOf(
  definition: SettingDefinition,
  row: StoredSetting | undefined,
  logger: Logger,
): unknown {
  if (row === undefined) return DEFAULT_GLOBAL_SETTINGS[definition.field];
  const parsed = SETTING_VALUE_SCHEMAS[definition.field].safeParse(row.value);
  if (parsed.success) return parsed.data;
  // SQL validates on write, so this means a hand edit; keep the console usable and say so.
  logger.warn('stored platform setting is invalid; using the default', { key: definition.key });
  return DEFAULT_GLOBAL_SETTINGS[definition.field];
}

function metaOf(definition: SettingDefinition, row: StoredSetting | undefined): SettingMetaDto {
  return {
    field: definition.field,
    key: definition.key,
    isPublic: definition.isPublic,
    version: row?.version ?? 0,
    updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
    updatedBy: row?.updatedBy ?? null,
  };
}

/**
 * Typed settings from key/value rows. Missing rows read as defaults at version 0, so a fresh
 * database and an old one behave the same.
 */
export function assembleSettings(
  rows: readonly StoredSetting[],
  logger: Logger,
  fields: readonly SettingField[] = SETTING_DEFINITIONS.map((d) => d.field),
): { values: Partial<GlobalSettingsValues>; meta: SettingMetaDto[] } {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const values: Record<string, unknown> = {};
  const meta: SettingMetaDto[] = [];
  for (const definition of SETTING_DEFINITIONS.filter((d) => fields.includes(d.field))) {
    const row = byKey.get(definition.key);
    values[definition.field] = valueOf(definition, row, logger);
    meta.push(metaOf(definition, row));
  }
  return { values, meta };
}

export function toGlobalSettingsDto(
  rows: readonly StoredSetting[],
  logger: Logger,
): GlobalSettingsDto {
  const { values, meta } = assembleSettings(rows, logger);
  return { values: { ...DEFAULT_GLOBAL_SETTINGS, ...values } as GlobalSettingsValues, meta };
}

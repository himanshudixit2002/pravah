import { CommonErrors, err, ok, type AsyncResult } from '@pravah/kernel';
import { ADMIN_ACTIONS } from '../../domain/admin-action';
import { PlatformAdminErrors } from '../../domain/errors';
import { type AdminWriteMeta, type PlatformSettingsRepository } from '../../domain/ports';
import { definitionOfKey, type SettingChange, type StoredSetting } from '../../domain/settings';
import { type InMemoryPlatformAdminDatabase } from './database';

/** `platform_settings` with `admin_update_settings`' per-key version checks and audit entries. */
export class InMemoryPlatformSettingsRepository implements PlatformSettingsRepository {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  list(): AsyncResult<readonly StoredSetting[]> {
    return Promise.resolve(ok([...this.db.settings.values()]));
  }

  listPublic(): AsyncResult<readonly StoredSetting[]> {
    return Promise.resolve(ok([...this.db.settings.values()].filter((s) => s.isPublic)));
  }

  async update(
    changes: readonly SettingChange[],
    meta: AdminWriteMeta,
  ): AsyncResult<readonly StoredSetting[]> {
    // Check everything first: the SQL function applies all changes or none.
    for (const change of changes) {
      const definition = definitionOfKey(change.key);
      if (definition === undefined)
        return err(PlatformAdminErrors.SettingUnknown({ key: change.key }));
      const version = this.db.settings.get(change.key)?.version ?? 0;
      if (version !== change.expectedVersion) {
        return err(
          CommonErrors.Conflict({
            key: change.key,
            actual: version,
            expected: change.expectedVersion,
          }),
        );
      }
    }
    const saved: StoredSetting[] = [];
    for (const change of changes) {
      const current = this.db.settings.get(change.key);
      const recorded = await this.db.recordAudited({
        meta,
        action: ADMIN_ACTIONS.settingUpdated,
        targetType: 'platform_setting',
        targetId: change.key,
        organizationId: null,
        before: { value: current?.value ?? null },
        after: { value: change.value },
      });
      if (!recorded.ok) return recorded;
      const next: StoredSetting = {
        key: change.key,
        value: change.value,
        isPublic: definitionOfKey(change.key)?.isPublic ?? false,
        version: (current?.version ?? 0) + 1,
        updatedAt: meta.at,
        updatedBy: meta.adminUserId,
      };
      this.db.settings.set(change.key, next);
      saved.push(next);
    }
    return ok(saved);
  }
}

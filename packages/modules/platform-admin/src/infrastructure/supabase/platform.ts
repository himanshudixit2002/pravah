import { ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type PlatformAdminMember } from '../../domain/admin-action';
import { type PlatformCategory } from '../../domain/category';
import {
  type AdminWriteMeta,
  type CategoryRepository,
  type PlatformAdminRepository,
  type PlatformSettingsRepository,
} from '../../domain/ports';
import { type SettingChange, type StoredSetting } from '../../domain/settings';
import {
  asPlatformAdminClientLike,
  exactlyOne,
  many,
  type PlatformAdminClient,
  type PlatformAdminClientLike,
} from './client';
import {
  CategoryRowSchema,
  PlatformAdminRowSchema,
  PublicSettingsRowSchema,
  RevokedAdminRowSchema,
  SettingRowSchema,
  toCategory,
  toPlatformAdminMember,
  toStoredSetting,
} from './rows';

/** `platform_admins` through `admin_list_platform_admins` / `admin_grant_*` / `admin_revoke_*`. */
export class SupabasePlatformAdminRepository implements PlatformAdminRepository {
  private readonly client: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
  }

  async list(): AsyncResult<readonly PlatformAdminMember[]> {
    const rows = await many(
      this.client.rpc('admin_list_platform_admins', {}),
      PlatformAdminRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toPlatformAdminMember)) : rows;
  }

  async grant(
    userId: UserId,
    reason: string,
    meta: AdminWriteMeta,
  ): AsyncResult<PlatformAdminMember> {
    const row = await exactlyOne(
      this.client.rpc('admin_grant_platform_admin', {
        p_user: userId,
        p_reason: reason,
        p_correlation_id: meta.correlationId,
      }),
      PlatformAdminRowSchema,
      'admin_grant_platform_admin',
    );
    return row.ok ? ok(toPlatformAdminMember(row.value)) : row;
  }

  async revoke(userId: UserId, reason: string, meta: AdminWriteMeta): AsyncResult<void> {
    const row = await exactlyOne(
      this.client.rpc('admin_revoke_platform_admin', {
        p_user: userId,
        p_reason: reason,
        p_correlation_id: meta.correlationId,
      }),
      RevokedAdminRowSchema,
      'admin_revoke_platform_admin',
    );
    return row.ok ? ok() : row;
  }
}

/** Settings: the table under RLS for admins, `platform_public_settings()` for everyone. */
export class SupabasePlatformSettingsRepository implements PlatformSettingsRepository {
  private readonly client: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
  }

  async list(): AsyncResult<readonly StoredSetting[]> {
    const rows = await many(
      this.client.from('platform_settings').select('*').order('key'),
      SettingRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toStoredSetting)) : rows;
  }

  async listPublic(): AsyncResult<readonly StoredSetting[]> {
    const row = await exactlyOne(
      this.client.rpc('platform_public_settings', {}),
      PublicSettingsRowSchema,
      'platform_public_settings',
    );
    if (!row.ok) return row;
    return ok(
      Object.entries(row.value).map(([key, value]) => ({
        key,
        value,
        isPublic: true,
        version: 0,
        updatedAt: null,
        updatedBy: null,
      })),
    );
  }

  async update(
    changes: readonly SettingChange[],
    meta: AdminWriteMeta,
  ): AsyncResult<readonly StoredSetting[]> {
    const rows = await many(
      this.client.rpc('admin_update_settings', {
        p_changes: changes.map((c) => ({
          key: c.key,
          value: c.value,
          expectedVersion: c.expectedVersion,
        })),
        p_correlation_id: meta.correlationId,
      }),
      SettingRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toStoredSetting)) : rows;
  }
}

/** The taxonomy: RLS shows anyone the active rows; writes through the audited functions. */
export class SupabaseCategoryRepository implements CategoryRepository {
  private readonly client: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
  }

  async list(options: {
    readonly includeInactive: boolean;
  }): AsyncResult<readonly PlatformCategory[]> {
    const base = this.client.from('platform_categories').select('*');
    const query = options.includeInactive ? base : base.eq('is_active', true);
    const rows = await many(query.order('sort_order').order('key'), CategoryRowSchema);
    return rows.ok ? ok(rows.value.map(toCategory)) : rows;
  }

  async upsert(
    category: PlatformCategory,
    expectedVersion: number | null,
    meta: AdminWriteMeta,
  ): AsyncResult<PlatformCategory> {
    const row = await exactlyOne(
      this.client.rpc('admin_upsert_category', {
        p_key: category.key,
        p_parent_key: category.parentKey,
        p_name_en: category.nameEn,
        p_name_hi: category.nameHi,
        p_icon: category.icon,
        p_sort_order: category.sortOrder,
        p_is_active: category.isActive,
        p_expected_version: expectedVersion,
        p_correlation_id: meta.correlationId,
      }),
      CategoryRowSchema,
      'admin_upsert_category',
    );
    return row.ok ? ok(toCategory(row.value)) : row;
  }

  async reorder(
    parentKey: string | null,
    orderedKeys: readonly string[],
    meta: AdminWriteMeta,
  ): AsyncResult<readonly PlatformCategory[]> {
    const rows = await many(
      this.client.rpc('admin_reorder_categories', {
        p_parent_key: parentKey,
        p_keys: [...orderedKeys],
        p_correlation_id: meta.correlationId,
      }),
      CategoryRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toCategory)) : rows;
  }
}

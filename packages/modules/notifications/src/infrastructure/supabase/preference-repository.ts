import { ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type NotificationCategory } from '../../domain/categories';
import { type PreferenceRepository } from '../../domain/ports';
import { type NotificationPreference, type PreferenceMap } from '../../domain/preferences';
import { TABLES, type SupabaseLike } from './client';
import { failed } from './errors';
import { PreferenceRowSchema, parseRows, toPreference, toPreferenceRow } from './rows';

const PREFERENCE_COLUMNS =
  'user_id, category, push, in_app, email, quiet_hours_start, quiet_hours_end, timezone';

/** Plain table access: RLS lets a user read and write only their own rows; the worker reads everyone's. */
export class SupabasePreferenceRepository implements PreferenceRepository {
  constructor(private readonly db: SupabaseLike) {}

  async findByUser(userId: UserId): AsyncResult<readonly NotificationPreference[]> {
    const { data, error } = await this.db
      .from(TABLES.preferences)
      .select(PREFERENCE_COLUMNS)
      .eq('user_id', userId);
    if (error) return failed(error);
    const rows = parseRows(PreferenceRowSchema, data);
    return rows.ok ? ok(rows.value.map(toPreference)) : rows;
  }

  async findByUsers(userIds: readonly UserId[]): AsyncResult<ReadonlyMap<UserId, PreferenceMap>> {
    if (userIds.length === 0) return ok(new Map());
    const { data, error } = await this.db
      .from(TABLES.preferences)
      .select(PREFERENCE_COLUMNS)
      .in('user_id', userIds);
    if (error) return failed(error);
    const rows = parseRows(PreferenceRowSchema, data);
    if (!rows.ok) return rows;
    const out = new Map<UserId, Map<NotificationCategory, NotificationPreference>>();
    for (const row of rows.value) {
      const preference = toPreference(row);
      const byCategory =
        out.get(preference.userId) ?? new Map<NotificationCategory, NotificationPreference>();
      byCategory.set(preference.category, preference);
      out.set(preference.userId, byCategory);
    }
    return ok(out);
  }

  async upsert(preferences: readonly NotificationPreference[]): AsyncResult<void> {
    if (preferences.length === 0) return ok();
    const { error } = await this.db
      .from(TABLES.preferences)
      .upsert(preferences.map(toPreferenceRow), { onConflict: 'user_id,category' });
    if (error) return failed(error);
    return ok();
  }
}

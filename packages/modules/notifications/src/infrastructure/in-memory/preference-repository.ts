import { ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type NotificationCategory } from '../../domain/categories';
import { type PreferenceRepository } from '../../domain/ports';
import { type NotificationPreference, type PreferenceMap } from '../../domain/preferences';

export class InMemoryPreferenceRepository implements PreferenceRepository {
  readonly preferences = new Map<UserId, Map<NotificationCategory, NotificationPreference>>();

  findByUser(userId: UserId): AsyncResult<readonly NotificationPreference[]> {
    return Promise.resolve(ok([...(this.preferences.get(userId)?.values() ?? [])]));
  }

  findByUsers(userIds: readonly UserId[]): AsyncResult<ReadonlyMap<UserId, PreferenceMap>> {
    const out = new Map<UserId, PreferenceMap>();
    for (const userId of userIds) {
      const stored = this.preferences.get(userId);
      if (stored) out.set(userId, new Map(stored));
    }
    return Promise.resolve(ok(out));
  }

  upsert(preferences: readonly NotificationPreference[]): AsyncResult<void> {
    for (const p of preferences) {
      const byCategory =
        this.preferences.get(p.userId) ?? new Map<NotificationCategory, NotificationPreference>();
      byCategory.set(p.category, p);
      this.preferences.set(p.userId, byCategory);
    }
    return Promise.resolve(ok());
  }
}

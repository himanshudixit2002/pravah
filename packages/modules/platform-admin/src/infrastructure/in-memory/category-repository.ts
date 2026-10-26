import { CommonErrors, err, ok, type AsyncResult } from '@pravah/kernel';
import { ADMIN_ACTIONS } from '../../domain/admin-action';
import { planReorder, type PlatformCategory } from '../../domain/category';
import { PlatformAdminErrors } from '../../domain/errors';
import { type AdminWriteMeta, type CategoryRepository } from '../../domain/ports';
import { type InMemoryPlatformAdminDatabase } from './database';

/** `platform_categories`, seeded with the launch taxonomy; the twin of `admin_upsert_category`. */
export class InMemoryCategoryRepository implements CategoryRepository {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  list(options: { readonly includeInactive: boolean }): AsyncResult<readonly PlatformCategory[]> {
    const all = [...this.db.categories.values()];
    return Promise.resolve(ok(options.includeInactive ? all : all.filter((c) => c.isActive)));
  }

  async upsert(
    category: PlatformCategory,
    expectedVersion: number | null,
    meta: AdminWriteMeta,
  ): AsyncResult<PlatformCategory> {
    const current = this.db.categories.get(category.key);
    if (expectedVersion === null && current !== undefined) {
      return err(PlatformAdminErrors.CategoryExists({ key: category.key }));
    }
    if (expectedVersion !== null) {
      if (current === undefined)
        return err(PlatformAdminErrors.CategoryNotFound({ key: category.key }));
      if (current.version !== expectedVersion) {
        return err(
          CommonErrors.Conflict({
            key: category.key,
            actual: current.version,
            expected: expectedVersion,
          }),
        );
      }
    }
    if (category.parentKey !== null && !this.db.categories.has(category.parentKey)) {
      return err(PlatformAdminErrors.CategoryNotFound({ key: category.parentKey }));
    }
    const stored: PlatformCategory = { ...category, version: (current?.version ?? 0) + 1 };
    const recorded = await this.db.recordAudited({
      meta,
      action: current === undefined ? ADMIN_ACTIONS.categoryCreated : ADMIN_ACTIONS.categoryUpdated,
      targetType: 'platform_category',
      targetId: category.key,
      organizationId: null,
      before: current ?? null,
      after: stored,
    });
    if (!recorded.ok) return recorded;
    this.db.categories.set(stored.key, stored);
    return ok(stored);
  }

  async reorder(
    parentKey: string | null,
    orderedKeys: readonly string[],
    meta: AdminWriteMeta,
  ): AsyncResult<readonly PlatformCategory[]> {
    const plan = planReorder([...this.db.categories.values()], parentKey, orderedKeys);
    if (!plan.ok) return plan;
    const recorded = await this.db.recordAudited({
      meta,
      action: ADMIN_ACTIONS.categoriesReordered,
      targetType: 'platform_category',
      targetId: parentKey ?? 'root',
      organizationId: null,
      before: null,
      after: { parentKey, orderedKeys },
    });
    if (!recorded.ok) return recorded;
    const saved: PlatformCategory[] = [];
    for (const { key, sortOrder } of plan.value) {
      const current = this.db.categories.get(key);
      if (current === undefined) continue;
      const next = { ...current, sortOrder, version: current.version + 1 };
      this.db.categories.set(key, next);
      saved.push(next);
    }
    return ok(saved);
  }
}

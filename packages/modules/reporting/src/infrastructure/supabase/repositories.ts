import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type SavedFilterId } from '../../domain/ids';
import { type SavedFilterRepository, type WidgetLayoutRepository } from '../../domain/ports';
import { type SavedFilter } from '../../domain/saved-filter';
import { type DashboardLayout, type WidgetPlacement } from '../../domain/widget-layout';
import { many, one, run, type SupabaseClientLike } from './client';
import { toLayout, toSavedFilter } from './mappers';
import { LayoutRowSchema, SavedFilterRowSchema } from './rows';

/** A write that returned no row lost an optimistic-concurrency race (or RLS hid the row). */
export function conflictIfMissing<T>(
  row: Result<T | null, DomainError>,
  record: string,
): Result<T, DomainError> {
  if (!row.ok) return row;
  return row.value === null ? err(CommonErrors.Conflict({ record })) : ok(row.value);
}

/** `dashboard_layouts` under RLS (owner only); the version column is bumped by trigger. */
export class SupabaseWidgetLayoutRepository implements WidgetLayoutRepository {
  constructor(private readonly client: SupabaseClientLike) {}

  async find(userId: UserId, organizationId: OrganizationId): AsyncResult<DashboardLayout | null> {
    const row = await one(
      this.client
        .from('dashboard_layouts')
        .select('*')
        .eq('user_id', userId)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      LayoutRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toLayout(row.value)) : row;
  }

  async save(
    userId: UserId,
    organizationId: OrganizationId,
    items: readonly WidgetPlacement[],
    expectedVersion: number,
  ): AsyncResult<DashboardLayout> {
    const layout = items.map((item) => ({ ...item }));
    const query =
      expectedVersion === 0
        ? this.client
            .from('dashboard_layouts')
            .insert({ user_id: userId, organization_id: organizationId, layout })
        : this.client
            .from('dashboard_layouts')
            .update({ layout })
            .eq('user_id', userId)
            .eq('organization_id', organizationId)
            .eq('version', expectedVersion);
    const row = conflictIfMissing(
      await one(query.select('*').maybeSingle(), LayoutRowSchema),
      'dashboard_layout',
    );
    return row.ok ? ok(toLayout(row.value)) : row;
  }

  async remove(userId: UserId, organizationId: OrganizationId): AsyncResult<void> {
    const done = await run(
      this.client
        .from('dashboard_layouts')
        .delete()
        .eq('user_id', userId)
        .eq('organization_id', organizationId),
    );
    return done.ok ? ok() : done;
  }
}

/** `saved_report_filters` under RLS (owner with report.view); one name per user and report. */
export class SupabaseSavedFilterRepository implements SavedFilterRepository {
  constructor(private readonly client: SupabaseClientLike) {}

  async list(
    organizationId: OrganizationId,
    userId: UserId,
    reportId: string | null,
  ): AsyncResult<readonly SavedFilter[]> {
    let query = this.client
      .from('saved_report_filters')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('user_id', userId);
    if (reportId !== null) query = query.eq('report_id', reportId);
    const rows = await many(
      query.order('report_id', { ascending: true }).order('name', { ascending: true }),
      SavedFilterRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toSavedFilter)) : rows;
  }

  async find(organizationId: OrganizationId, id: SavedFilterId): AsyncResult<SavedFilter | null> {
    const row = await one(
      this.client
        .from('saved_report_filters')
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      SavedFilterRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toSavedFilter(row.value)) : row;
  }

  async create(filter: SavedFilter): AsyncResult<SavedFilter> {
    const row = conflictIfMissing(
      await one(
        this.client
          .from('saved_report_filters')
          .insert({
            id: filter.id,
            organization_id: filter.organizationId,
            user_id: filter.userId,
            report_id: filter.reportId,
            name: filter.name,
            params: filter.params,
          })
          .select('*')
          .maybeSingle(),
        SavedFilterRowSchema,
      ),
      'saved_report_filter',
    );
    return row.ok ? ok(toSavedFilter(row.value)) : row;
  }

  async delete(organizationId: OrganizationId, id: SavedFilterId): AsyncResult<void> {
    const done = await run(
      this.client
        .from('saved_report_filters')
        .delete()
        .eq('id', id)
        .eq('organization_id', organizationId),
    );
    return done.ok ? ok() : done;
  }
}

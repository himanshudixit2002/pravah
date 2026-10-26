import {
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import {
  type BusinessFilter,
  type BusinessOverview,
  type BusinessSummary,
  type StatusChange,
} from '../../domain/business';
import {
  type AdminWriteMeta,
  type BusinessDirectory,
  type VerificationQueueRepository,
} from '../../domain/ports';
import {
  type VerificationQueueFilter,
  type VerificationQueueItem,
} from '../../domain/verification';
import {
  asPlatformAdminClientLike,
  decodeKeyset,
  encodeKeyset,
  exactlyOne,
  many,
  one,
  type PlatformAdminClient,
  type PlatformAdminClientLike,
} from './client';
import {
  BusinessRowSchema,
  OverviewRowSchema,
  VerificationRowSchema,
  toBusinessOverview,
  toBusinessSummary,
  toVerificationItem,
} from './rows';

/** Businesses through the admin RPCs (definer functions that check `app.is_platform_admin()`). */
export class SupabaseBusinessDirectory implements BusinessDirectory {
  private readonly client: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
  }

  async search(filter: BusinessFilter, page: PageRequest): AsyncResult<Page<BusinessSummary>> {
    const cursor = decodeKeyset(page.cursor);
    if (!cursor.ok) return cursor;
    const rows = await many(
      this.client.rpc('admin_search_businesses', {
        p_query: filter.query ?? null,
        p_status: filter.status ?? null,
        p_plan_code: filter.planCode ?? null,
        p_verified: filter.verified ?? null,
        p_business_type: filter.businessType ?? null,
        p_cursor_at: cursor.value?.at ?? null,
        p_cursor_id: cursor.value?.id ?? null,
        p_limit: page.limit + 1,
      }),
      BusinessRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toBusinessSummary), page.limit, (b) =>
        encodeKeyset(null, b.createdAt, b.id),
      ),
    );
  }

  async findById(id: OrganizationId): AsyncResult<BusinessSummary | null> {
    const overview = await this.overview(id);
    if (!overview.ok) return overview;
    return ok(overview.value?.business ?? null);
  }

  async overview(id: OrganizationId): AsyncResult<BusinessOverview | null> {
    const row = await one(
      this.client.rpc('admin_business_overview', { p_org: id }),
      OverviewRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toBusinessOverview(row.value));
  }

  async changeStatus(change: StatusChange, meta: AdminWriteMeta): AsyncResult<BusinessSummary> {
    const fn = change.to === 'suspended' ? 'admin_suspend_org' : 'admin_reactivate_org';
    const row = await exactlyOne(
      this.client.rpc(fn, {
        p_org: change.organizationId,
        p_reason: change.reason,
        p_correlation_id: meta.correlationId,
      }),
      BusinessRowSchema,
      fn,
    );
    return row.ok ? ok(toBusinessSummary(row.value)) : row;
  }
}

/** The verification queue over `admin_list_verification_requests` / `admin_decide_verification`. */
export class SupabaseVerificationQueue implements VerificationQueueRepository {
  private readonly client: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
  }

  async list(
    filter: VerificationQueueFilter,
    page: PageRequest,
  ): AsyncResult<Page<VerificationQueueItem>> {
    const cursor = decodeKeyset(page.cursor);
    if (!cursor.ok) return cursor;
    const rows = await many(
      this.client.rpc('admin_list_verification_requests', {
        p_status: filter.status ?? 'pending',
        p_organization_id: filter.organizationId ?? null,
        p_id: null,
        p_cursor_at: cursor.value?.at ?? null,
        p_cursor_id: cursor.value?.id ?? null,
        p_limit: page.limit + 1,
      }),
      VerificationRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toVerificationItem), page.limit, (v) =>
        encodeKeyset(null, v.createdAt, v.id),
      ),
    );
  }

  async findById(id: string): AsyncResult<VerificationQueueItem | null> {
    const rows = await many(
      this.client.rpc('admin_list_verification_requests', {
        p_status: 'all',
        p_id: id,
        p_limit: 1,
      }),
      VerificationRowSchema,
    );
    if (!rows.ok) return rows;
    const [row] = rows.value;
    return ok(row === undefined ? null : toVerificationItem(row));
  }

  async decide(
    decided: VerificationQueueItem,
    meta: AdminWriteMeta,
  ): AsyncResult<VerificationQueueItem> {
    const row = await exactlyOne(
      this.client.rpc('admin_decide_verification', {
        p_request_id: decided.id,
        p_decision: decided.status,
        p_reason: decided.reason,
        p_correlation_id: meta.correlationId,
      }),
      VerificationRowSchema,
      'admin_decide_verification',
    );
    return row.ok ? ok(toVerificationItem(row.value)) : row;
  }
}

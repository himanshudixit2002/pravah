import 'server-only';
import { toAuditEntryDto, type AuditEntryDto } from '@pravah/audit';
import { tenantQuery } from '@/server/query';
import { requireOrgPermission } from '../shared/server';
import {
  AUDIT_PAGE_SIZE,
  readAuditFilters,
  toAuditFilter,
  type AuditFilterValues,
} from './audit-filters';

export interface AuditPageData {
  readonly values: AuditFilterValues;
  /** The same filter without paging, for the CSV export. */
  readonly exportFilter: ReturnType<typeof toAuditFilter>;
  readonly entries: readonly AuditEntryDto[];
  readonly nextCursor: string | null;
  readonly currentUserId: string | null;
  readonly timeZone: string;
}

/** One page of the organization's audit log for the URL's filters (`audit.view`). */
export async function loadAuditPage(
  orgSlug: string,
  params: Readonly<Record<string, string | readonly string[] | undefined>>,
): Promise<AuditPageData> {
  const actor = await requireOrgPermission(orgSlug, 'audit.view');
  const timeZone = actor.organization.timezone;
  const values = readAuditFilters(params);
  const filter = toAuditFilter(values, timeZone);
  const page = await tenantQuery(orgSlug, ({ container, ctx }) =>
    container.audit.listAuditEntries.execute(
      { ...filter, limit: AUDIT_PAGE_SIZE, ...(values.cursor ? { cursor: values.cursor } : {}) },
      ctx,
    ),
  );
  return {
    values,
    exportFilter: filter,
    entries: page.items.map(toAuditEntryDto),
    nextCursor: page.nextCursor,
    currentUserId: actor.ctx.actorId,
    timeZone,
  };
}

import {
  asId,
  requirePlatformAdmin,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import {
  PlatformAuditFilterInputSchema,
  type PlatformAuditFilterInput,
} from '../contracts/audit-filter';
import { type AuditEntry } from '../domain/audit-entry';
import { type AuditEntryQuery } from '../domain/ports';
import { toAuditFilter, toPageRequest } from './filters';
import { parseInput } from './validation';

/**
 * The admin console's view. `scope: 'platform'` (default) lists admin actions that belong to no
 * organization; `scope: 'all'` lists everything; `organizationId` narrows to one tenant.
 */
export class ListPlatformAuditQuery {
  constructor(private readonly query: AuditEntryQuery) {}

  async execute(input: PlatformAuditFilterInput, ctx: ActorContext): AsyncResult<Page<AuditEntry>> {
    const admin = requirePlatformAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(PlatformAuditFilterInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId: OrganizationId | null =
      parsed.value.organizationId === undefined
        ? null
        : asId<'OrganizationId'>(parsed.value.organizationId);
    const filter = toAuditFilter(
      parsed.value,
      organizationId === null ? parsed.value.scope : 'organization',
      organizationId,
    );
    if (!filter.ok) return filter;
    return this.query.list(filter.value, toPageRequest(parsed.value));
  }
}

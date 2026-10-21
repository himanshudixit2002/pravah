import { type ActorContext, type AsyncResult, type Page } from '@pravah/kernel';
import { AuditFilterInputSchema, type AuditFilterInput } from '../contracts/audit-filter';
import { type AuditEntry } from '../domain/audit-entry';
import { type AuditEntryQuery } from '../domain/ports';
import { requireAuditView, toAuditFilter, toPageRequest } from './filters';
import { parseInput } from './validation';

/** An organization's own audit log, newest first, filtered and keyset-paginated. */
export class ListAuditEntriesQuery {
  constructor(private readonly query: AuditEntryQuery) {}

  async execute(input: AuditFilterInput, ctx: ActorContext): AsyncResult<Page<AuditEntry>> {
    const organization = requireAuditView(ctx);
    if (!organization.ok) return organization;
    const parsed = parseInput(AuditFilterInputSchema, input);
    if (!parsed.ok) return parsed;
    const filter = toAuditFilter(parsed.value, 'organization', organization.value);
    if (!filter.ok) return filter;
    return this.query.list(filter.value, toPageRequest(parsed.value));
  }
}

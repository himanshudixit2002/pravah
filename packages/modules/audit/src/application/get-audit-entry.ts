import { CommonErrors, asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import { type AuditEntry, type AuditEntryId } from '../domain/audit-entry';
import { type AuditEntryQuery } from '../domain/ports';
import { requireAuditView } from './filters';
import { parseInput } from './validation';

export const GetAuditEntryInputSchema = z.object({ entryId: z.uuid() });
export type GetAuditEntryInput = z.infer<typeof GetAuditEntryInputSchema>;

/** One entry for the detail drawer. Members see their organization's entries, platform admins any. */
export class GetAuditEntryQuery {
  constructor(private readonly query: AuditEntryQuery) {}

  async execute(input: GetAuditEntryInput, ctx: ActorContext): AsyncResult<AuditEntry> {
    const parsed = parseInput(GetAuditEntryInputSchema, input);
    if (!parsed.ok) return parsed;
    const id: AuditEntryId = asId<'AuditEntryId'>(parsed.value.entryId);
    const found = ctx.isPlatformAdmin
      ? await this.query.findById(id, { scope: 'all', organizationId: null })
      : await this.findForMember(id, ctx);
    if (!found.ok) return found;
    return found.value === null
      ? err(CommonErrors.NotFound({ entryId: parsed.value.entryId }))
      : ok(found.value);
  }

  private async findForMember(id: AuditEntryId, ctx: ActorContext): AsyncResult<AuditEntry | null> {
    const organization = requireAuditView(ctx);
    if (!organization.ok) return organization;
    return this.query.findById(id, { scope: 'organization', organizationId: organization.value });
  }
}

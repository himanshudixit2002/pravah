import { CommonErrors, asId, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type Draw } from '../../domain/draw/draw';
import { type DrawEntryProps } from '../../domain/draw/entry';
import { type DrawId, type InvoiceId } from '../../domain/ids';
import {
  type DrawEntryRepository,
  type NewFreeEntry,
  type NewGrantEntry,
} from '../../domain/ports';
import {
  ENGAGEMENT_FUNCTIONS as FN,
  ENGAGEMENT_TABLES as T,
  fetchMany,
  fetchOne,
  type SupabaseLike,
} from './client';
import { EntryRowSchema, toEntryProps } from './rows';

/** Entries: grants and free entries are server-side (service client), commit candidates member-side. */
export class SupabaseDrawEntryRepository implements DrawEntryRepository {
  constructor(
    private readonly session: SupabaseLike,
    private readonly service: SupabaseLike,
  ) {}

  private async entry(query: ReturnType<SupabaseLike['rpc']>): AsyncResult<DrawEntryProps> {
    const row = await fetchOne(query, EntryRowSchema);
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.Unexpected({ reason: 'no entry returned' }))
      : ok(toEntryProps(row.value));
  }

  addFromGrant(entry: NewGrantEntry): AsyncResult<DrawEntryProps> {
    return this.entry(
      this.service.rpc(FN.addGrantEntry, {
        p_id: entry.id,
        p_org: entry.organizationId,
        p_campaign_id: entry.campaignId,
        p_requested_draw_id: entry.requestedDrawId,
        p_customer_id: entry.customerId,
        p_weight: entry.weight,
        p_source_ref: entry.sourceRef,
        p_source_invoice_id: entry.sourceInvoiceId,
      }),
    );
  }

  addFreeEntry(entry: NewFreeEntry): AsyncResult<DrawEntryProps> {
    return this.entry(
      this.service.rpc(FN.addFreeEntry, {
        p_entry_id: entry.id,
        p_draw_id: entry.drawId,
        p_customer_id: entry.customerId,
        p_user_id: entry.userId,
        p_region_code: entry.declaration.regionCode ?? null,
      }),
    );
  }

  async commitCandidates(draw: Draw, asOf: Date): AsyncResult<DrawEntryProps[]> {
    const rows = await fetchMany(
      this.session.rpc(FN.commitCandidates, { p_draw_id: draw.id, p_as_of: asOf.toISOString() }),
      EntryRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map(toEntryProps));
  }

  async markInvoiceVoided(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<number> {
    const count = await fetchOne(
      this.service.rpc(FN.markInvoiceVoided, { p_org: organizationId, p_invoice_id: invoiceId }),
      z.number().int(),
    );
    if (!count.ok) return count;
    return ok(count.value ?? 0);
  }

  async invoiceIdsForDraw(
    organizationId: OrganizationId,
    drawId: DrawId,
  ): AsyncResult<InvoiceId[]> {
    const rows = await fetchMany(
      this.session
        .from(T.entries)
        .select('source_invoice_id')
        .eq('organization_id', organizationId)
        .eq('draw_id', drawId)
        .eq('status', 'eligible'),
      z.object({ source_invoice_id: z.string().nullable() }),
    );
    if (!rows.ok) return rows;
    return ok([
      ...new Set(
        rows.value.flatMap((r) =>
          r.source_invoice_id ? [asId<'InvoiceId'>(r.source_invoice_id)] : [],
        ),
      ),
    ]);
  }
}

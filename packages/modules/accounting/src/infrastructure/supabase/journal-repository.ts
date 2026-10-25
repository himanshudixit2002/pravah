import { type SupabaseClient } from '@supabase/supabase-js';
import {
  decodeCursor,
  encodeCursor,
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { z } from 'zod';
import { type JournalId } from '../../domain/ids';
import { Journal } from '../../domain/journal';
import {
  type JournalFilter,
  type JournalRepository,
  type PostJournalOptions,
} from '../../domain/ports';
import { many, one, required } from './client';
import { JournalRowSchema, toJournalJson, toJournalProps } from './rows';

const TABLE = 'journals';
const SELECT = '*, journal_lines(*)';
const ReverseResultSchema = z.object({ original: JournalRowSchema, reversal: JournalRowSchema });

export class SupabaseJournalRepository implements JournalRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async findById(organizationId: OrganizationId, id: JournalId): AsyncResult<Journal | null> {
    const row = await one(
      this.supabase
        .from(TABLE)
        .select(SELECT)
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      JournalRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Journal.rehydrate(toJournalProps(row.value)));
  }

  async findBySource(
    organizationId: OrganizationId,
    sourceType: string,
    sourceId: string,
  ): AsyncResult<Journal | null> {
    const row = await one(
      this.supabase
        .from(TABLE)
        .select(SELECT)
        .eq('organization_id', organizationId)
        .eq('source_type', sourceType)
        .eq('source_id', sourceId)
        .limit(1)
        .maybeSingle(),
      JournalRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Journal.rehydrate(toJournalProps(row.value)));
  }

  async list(
    organizationId: OrganizationId,
    filter: JournalFilter,
    page: PageRequest,
  ): AsyncResult<Page<Journal>> {
    let query = this.supabase.from(TABLE).select(SELECT).eq('organization_id', organizationId);
    if (filter.status !== undefined) query = query.eq('status', filter.status);
    if (filter.from !== undefined) query = query.gte('journal_date', filter.from);
    if (filter.to !== undefined) query = query.lte('journal_date', filter.to);
    if (filter.sourceType !== undefined) query = query.eq('source_type', filter.sourceType);
    if (filter.branchId !== undefined) query = query.eq('branch_id', filter.branchId);
    const cursor =
      page.cursor === undefined ? null : decodeCursor<{ date: string; id: string }>(page.cursor);
    if (cursor !== null) {
      // Keyset: strictly before the cursor in (journal_date desc, id desc) order.
      query = query.or(
        `journal_date.lt.${cursor.date},and(journal_date.eq.${cursor.date},id.lt.${cursor.id})`,
      );
    }
    const rows = await many(
      query
        .order('journal_date', { ascending: false })
        .order('id', { ascending: false })
        .limit(page.limit + 1),
      JournalRowSchema,
    );
    if (!rows.ok) return rows;
    const journals = rows.value.map((r) => Journal.rehydrate(toJournalProps(r)));
    return ok(
      pageFromRows(journals, page.limit, (j) => encodeCursor({ date: j.journalDate, id: j.id })),
    );
  }

  async saveDraft(journal: Journal): AsyncResult<Journal> {
    const row = await required(
      this.supabase.rpc('acct_save_draft_journal', {
        p_org: journal.organizationId,
        p_journal: toJournalJson(journal, null),
      }),
      JournalRowSchema,
      'acct_save_draft_journal',
    );
    if (!row.ok) return row;
    return ok(Journal.rehydrate(toJournalProps(row.value)));
  }

  async post(journal: Journal, options: PostJournalOptions): AsyncResult<Journal> {
    const row = await required(
      this.supabase.rpc('acct_post_journal', {
        p_org: journal.organizationId,
        p_journal: toJournalJson(journal, options.periodId),
      }),
      JournalRowSchema,
      'acct_post_journal',
    );
    if (!row.ok) return row;
    return ok(Journal.rehydrate(toJournalProps(row.value)));
  }

  async reverse(
    original: Journal,
    reversal: Journal,
    _options: PostJournalOptions,
  ): AsyncResult<{ original: Journal; reversal: Journal }> {
    const r = reversal.snapshot();
    const result = await required(
      this.supabase.rpc('acct_reverse_journal', {
        p_journal_id: original.id,
        p_date: r.journalDate,
        p_reason: r.narration,
        p_reversal_id: r.id,
      }),
      ReverseResultSchema,
      'acct_reverse_journal',
    );
    if (!result.ok) return result;
    return ok({
      original: Journal.rehydrate(toJournalProps(result.value.original)),
      reversal: Journal.rehydrate(toJournalProps(result.value.reversal)),
    });
  }
}

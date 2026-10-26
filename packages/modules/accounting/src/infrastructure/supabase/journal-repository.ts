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
  type ReverseJournalCommand,
} from '../../domain/ports';
import {
  asClientLike,
  many,
  one,
  required,
  type AccountingClient,
  type SupabaseClientLike,
} from './client';
import { JournalRowSchema, toJournalJson, toJournalProps, traceOf } from './rows';

const TABLE = 'journals';
const SELECT = '*, journal_lines(*)';
const ReverseResultSchema = z.object({ original: JournalRowSchema, reversal: JournalRowSchema });
const CursorSchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), id: z.uuid() });

/** Reads through RLS (`ledger.view`); every write is a SQL function (drafts, posting, reversal). */
export class SupabaseJournalRepository implements JournalRepository {
  private readonly supabase: SupabaseClientLike;

  constructor(client: AccountingClient) {
    this.supabase = asClientLike(client);
  }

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
    const cursor = CursorSchema.safeParse(
      page.cursor === undefined ? null : decodeCursor(page.cursor),
    );
    if (cursor.success) {
      // Keyset with the id tiebreaker: strictly after the cursor in (journal_date desc, id desc).
      const { date, id } = cursor.data;
      query = query.or(`journal_date.lt.${date},and(journal_date.eq.${date},id.lt.${id})`);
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
        p_journal: toJournalJson(journal),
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
        p_journal: toJournalJson(journal, traceOf(options)),
      }),
      JournalRowSchema,
      'acct_post_journal',
    );
    if (!row.ok) return row;
    return ok(Journal.rehydrate(toJournalProps(row.value)));
  }

  async reverse(
    command: ReverseJournalCommand,
  ): AsyncResult<{ original: Journal; reversal: Journal }> {
    const r = command.reversal.snapshot();
    const result = await required(
      this.supabase.rpc('acct_reverse_journal', {
        p_journal_id: command.original.id,
        p_date: r.journalDate,
        p_reason: command.reason,
        p_reversal_id: r.id,
        p_correlation_id: command.posting.correlationId,
        p_causation_id: command.posting.causationId,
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

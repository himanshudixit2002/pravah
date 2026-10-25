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
import { type JournalId } from '../../domain/ids';
import { Journal } from '../../domain/journal';
import {
  type JournalFilter,
  type JournalRepository,
  type PostJournalOptions,
} from '../../domain/ports';
import { type InMemoryAccountingDatabase } from './database';

export class InMemoryJournalRepository implements JournalRepository {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  findById(organizationId: OrganizationId, id: JournalId): AsyncResult<Journal | null> {
    const stored = this.db.journals.get(id);
    return Promise.resolve(
      ok(stored?.organizationId === organizationId ? Journal.rehydrate(stored) : null),
    );
  }

  findBySource(
    organizationId: OrganizationId,
    sourceType: string,
    sourceId: string,
  ): AsyncResult<Journal | null> {
    const stored = this.db.findBySource(organizationId, sourceType, sourceId);
    return Promise.resolve(ok(stored === null ? null : Journal.rehydrate(stored)));
  }

  list(
    organizationId: OrganizationId,
    filter: JournalFilter,
    page: PageRequest,
  ): AsyncResult<Page<Journal>> {
    const cursor =
      page.cursor === undefined ? null : decodeCursor<{ date: string; id: string }>(page.cursor);
    const rows = this.db
      .journalsOf(organizationId)
      .filter((j) => filter.status === undefined || j.status === filter.status)
      .filter((j) => filter.from === undefined || j.journalDate >= filter.from)
      .filter((j) => filter.to === undefined || j.journalDate <= filter.to)
      .filter((j) => filter.sourceType === undefined || j.sourceType === filter.sourceType)
      .filter((j) => filter.branchId === undefined || j.branchId === filter.branchId)
      .sort((a, b) => b.journalDate.localeCompare(a.journalDate) || b.id.localeCompare(a.id))
      .filter(
        (j) =>
          cursor === null ||
          j.journalDate < cursor.date ||
          (j.journalDate === cursor.date && j.id < cursor.id),
      )
      .slice(0, page.limit + 1)
      .map((j) => Journal.rehydrate(j));
    return Promise.resolve(
      ok(pageFromRows(rows, page.limit, (j) => encodeCursor({ date: j.journalDate, id: j.id }))),
    );
  }

  saveDraft(journal: Journal): AsyncResult<Journal> {
    return Promise.resolve(this.db.saveDraft(journal));
  }

  post(journal: Journal, options: PostJournalOptions): AsyncResult<Journal> {
    return Promise.resolve(this.db.postJournal(journal, options));
  }

  reverse(
    original: Journal,
    reversal: Journal,
    options: PostJournalOptions,
  ): AsyncResult<{ original: Journal; reversal: Journal }> {
    const posted = this.db.postJournal(reversal, options);
    if (!posted.ok) return Promise.resolve(posted);
    const marked = this.db.markReversed(original.id, posted.value.id, options.at);
    if (!marked.ok) return Promise.resolve(marked);
    return Promise.resolve(ok({ original: marked.value, reversal: posted.value }));
  }
}

import { type ContractSuite } from '@pravah/testing';
import { type OrganizationId, type UserId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type IsoDate } from '../../domain/dates';
import { type Journal } from '../../domain/journal';
import {
  type JournalRepository,
  type PeriodRepository,
  type PostJournalOptions,
} from '../../domain/ports';

export interface JournalRepositoryFixture {
  readonly journals: JournalRepository;
  readonly periods: PeriodRepository;
  readonly organizationId: OrganizationId;
  readonly actorId: UserId;
  /** A balanced draft journal on `date`; `major` is the amount in rupees. */
  draft(date: string, major: number, source?: { type: string; id: string }): Journal;
  /** Posting options for the open period containing `date`. */
  posting(date: IsoDate): Promise<PostJournalOptions>;
  lockPeriodOf(date: IsoDate): Promise<void>;
}

export const journalRepositoryContract: ContractSuite<JournalRepositoryFixture> = (factory) => {
  it('posts with a gapless number per fiscal year and finds by id and source', async () => {
    const f = await factory();
    const a = f.draft('2026-04-10', 100, { type: 'invoice', id: 'inv-1' });
    const posted = await f.journals.post(a, await f.posting(a.journalDate));
    expect(posted.ok && posted.value.status).toBe('posted');
    expect(posted.ok && posted.value.number).toBe('JV/2026-27/0001');
    const b = f.draft('2026-05-10', 50);
    const second = await f.journals.post(b, await f.posting(b.journalDate));
    expect(second.ok && second.value.number).toBe('JV/2026-27/0002');
    const byId = await f.journals.findById(f.organizationId, a.id);
    expect(byId.ok && byId.value?.lines).toHaveLength(2);
    const bySource = await f.journals.findBySource(f.organizationId, 'invoice', 'inv-1');
    expect(bySource.ok && bySource.value?.id).toBe(a.id);
    // Same source again: the earlier journal comes back and nothing new is stored.
    const dup = f.draft('2026-04-11', 100, { type: 'invoice', id: 'inv-1' });
    const again = await f.journals.post(dup, await f.posting(dup.journalDate));
    expect(again.ok && again.value.id).toBe(a.id);
    const page = await f.journals.list(f.organizationId, {}, { limit: 1 });
    expect(page.ok && page.value.items[0]?.id).toBe(b.id);
    expect(page.ok && page.value.nextCursor).not.toBeNull();
    const next = await f.journals.list(
      f.organizationId,
      {},
      { limit: 1, cursor: page.ok ? (page.value.nextCursor ?? '') : '' },
    );
    expect(next.ok && next.value.items[0]?.id).toBe(a.id);
    const filtered = await f.journals.list(
      f.organizationId,
      { sourceType: 'invoice', from: '2026-04-01' as IsoDate, to: '2026-04-30' as IsoDate },
      { limit: 10 },
    );
    expect(filtered.ok && filtered.value.items.map((j) => j.id)).toEqual([a.id]);
  });

  it('keeps drafts editable, refuses posting into a locked period and reverses once', async () => {
    const f = await factory();
    const draft = f.draft('2026-06-10', 10);
    const saved = await f.journals.saveDraft(draft);
    expect(saved.ok && saved.value.status).toBe('draft');
    const found = await f.journals.findById(f.organizationId, draft.id);
    expect(found.ok && found.value?.status).toBe('draft');
    await f.lockPeriodOf(draft.journalDate);
    const refused = await f.journals.post(draft, await f.posting(draft.journalDate));
    expect(!refused.ok && refused.error.code).toBe('ACCT_PERIOD_LOCKED');
    const original = f.draft('2026-07-10', 10);
    const posted = await f.journals.post(original, await f.posting(original.journalDate));
    if (!posted.ok) throw new Error(posted.error.toString());
    const mirror = posted.value.reversal({
      id: f.draft('2026-07-11', 10).id,
      journalDate: '2026-07-11' as IsoDate,
      reason: 'oops',
      createdBy: f.actorId,
      createdAt: new Date(),
    });
    if (!mirror.ok) throw new Error('mirror');
    const reversed = await f.journals.reverse(
      posted.value,
      mirror.value,
      await f.posting(mirror.value.journalDate),
    );
    expect(reversed.ok && reversed.value.original.status).toBe('reversed');
    expect(reversed.ok && reversed.value.reversal.status).toBe('posted');
    expect(reversed.ok && reversed.value.reversal.snapshot().reversesJournalId).toBe(original.id);
    expect(reversed.ok && reversed.value.reversal.lines[0]?.credit.amount).toBe(1000n);
    const immutable = await f.journals.saveDraft(posted.value);
    expect(!immutable.ok && immutable.error.code).toBe('ACCT_JOURNAL_IMMUTABLE');
  });
};

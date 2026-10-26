import { type ContractSuite } from '@pravah/testing';
import { type OrganizationId, type UserId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { isoDate } from '../../domain/dates';
import { type JournalId } from '../../domain/ids';
import { type Journal } from '../../domain/journal';
import { type JournalRepository, type PostJournalOptions } from '../../domain/ports';

export interface JournalRepositoryFixture {
  readonly journals: JournalRepository;
  readonly organizationId: OrganizationId;
  readonly actorId: UserId;
  /** A balanced draft on `date` (Dr rent / Cr bank); `major` is the amount in rupees. */
  draft(date: string, major: number, source?: { type: string; id: string }): Journal;
  /** Posting options for the period containing `date`. */
  posting(date: string): Promise<PostJournalOptions>;
  lockPeriodOf(date: string): Promise<void>;
  newJournalId(): JournalId;
}

function mustPost(posted: Awaited<ReturnType<JournalRepository['post']>>): Journal {
  if (!posted.ok) throw new Error(posted.error.toString());
  return posted.value;
}

export const journalRepositoryContract: ContractSuite<JournalRepositoryFixture> = (factory) => {
  it('posts with a gapless number per fiscal year and finds by id and source', async () => {
    const f = await factory();
    const a = f.draft('2026-04-10', 100, { type: 'invoice', id: 'inv-1' });
    const posted = mustPost(await f.journals.post(a, await f.posting('2026-04-10')));
    expect(posted).toMatchObject({ status: 'posted', number: 'JV/2026-27/0001' });
    expect(posted.snapshot().periodId).not.toBeNull();
    const b = mustPost(
      await f.journals.post(f.draft('2026-05-10', 50), await f.posting('2026-05-10')),
    );
    expect(b.number).toBe('JV/2026-27/0002');
    const nextYear = f.draft('2027-04-02', 5);
    const c = mustPost(await f.journals.post(nextYear, await f.posting('2027-04-02')));
    expect(c.number).toBe('JV/2027-28/0001');
    const byId = await f.journals.findById(f.organizationId, a.id);
    expect(byId.ok && byId.value?.lines.map((l) => l.debit.amount)).toEqual([10_000n, 0n]);
    const bySource = await f.journals.findBySource(f.organizationId, 'invoice', 'inv-1');
    expect(bySource.ok && bySource.value?.id).toBe(a.id);
    const missing = await f.journals.findBySource(f.organizationId, 'invoice', 'nope');
    expect(missing).toEqual({ ok: true, value: null });
  });

  it('returns the earlier journal for a repeated source and never numbers it twice', async () => {
    const f = await factory();
    const first = mustPost(
      await f.journals.post(
        f.draft('2026-04-10', 100, { type: 'invoice', id: 'dup' }),
        await f.posting('2026-04-10'),
      ),
    );
    const again = f.draft('2026-04-11', 999, { type: 'invoice', id: 'dup' });
    const second = mustPost(await f.journals.post(again, await f.posting('2026-04-11')));
    expect(second.id).toBe(first.id);
    expect(second.totalDebit().amount).toBe(10_000n);
    const stored = await f.journals.findById(f.organizationId, again.id);
    expect(stored).toEqual({ ok: true, value: null });
    const next = mustPost(
      await f.journals.post(f.draft('2026-04-12', 1), await f.posting('2026-04-12')),
    );
    expect(next.number).toBe('JV/2026-27/0002');
  });

  it('lists newest first with a keyset cursor and filters', async () => {
    const f = await factory();
    const ids: JournalId[] = [];
    for (const day of ['2026-04-10', '2026-04-10', '2026-04-11']) {
      ids.push(
        mustPost(
          await f.journals.post(
            f.draft(day, 10, { type: 'invoice', id: `${day}-${ids.length}` }),
            await f.posting(day),
          ),
        ).id,
      );
    }
    const seen: JournalId[] = [];
    let cursor: string | undefined;
    do {
      const page = await f.journals.list(
        f.organizationId,
        {},
        cursor === undefined ? { limit: 1 } : { limit: 1, cursor },
      );
      if (!page.ok) throw new Error('page');
      seen.push(...page.value.items.map((j) => j.id));
      cursor = page.value.nextCursor ?? undefined;
    } while (cursor !== undefined);
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(3);
    expect(seen[0]).toBe(ids[2]);
    const filtered = await f.journals.list(
      f.organizationId,
      {
        sourceType: 'invoice',
        from: isoDate('2026-04-11'),
        to: isoDate('2026-04-30'),
        status: 'posted',
      },
      { limit: 10 },
    );
    expect(filtered.ok && filtered.value.items.map((j) => j.id)).toEqual([ids[2]]);
  });

  it('saves drafts with optimistic versions and keeps posted journals immutable', async () => {
    const f = await factory();
    const draft = f.draft('2026-06-10', 10);
    const saved = await f.journals.saveDraft(draft);
    expect(saved.ok && saved.value.status).toBe('draft');
    const found = await f.journals.findById(f.organizationId, draft.id);
    expect(found.ok && found.value).toMatchObject({ status: 'draft', number: null });
    if (!found.ok || found.value === null) throw new Error('draft');
    const submitted = found.value;
    expect(submitted.submitForApproval(new Date()).ok).toBe(true);
    const pending = await f.journals.saveDraft(submitted);
    expect(pending.ok && pending.value.status).toBe('pending_approval');
    const stale = await f.journals.saveDraft(draft);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const posted = mustPost(await f.journals.post(submitted, await f.posting('2026-06-10')));
    expect(posted.status).toBe('posted');
    const immutable = await f.journals.saveDraft(posted);
    expect(!immutable.ok && immutable.error.code).toBe('ACCT_JOURNAL_IMMUTABLE');
  });

  it('refuses postings into a locked period', async () => {
    const f = await factory();
    const options = await f.posting('2026-06-10');
    await f.lockPeriodOf('2026-06-10');
    const refused = await f.journals.post(f.draft('2026-06-10', 10), options);
    expect(!refused.ok && refused.error.code).toBe('ACCT_PERIOD_LOCKED');
  });

  it('reverses a posted journal exactly once with mirrored lines', async () => {
    const f = await factory();
    const original = mustPost(
      await f.journals.post(f.draft('2026-07-10', 10), await f.posting('2026-07-10')),
    );
    const mirror = original.reverse({
      id: f.newJournalId(),
      journalDate: isoDate('2026-07-11'),
      reason: 'oops',
      createdBy: f.actorId,
      createdAt: new Date(),
    });
    if (!mirror.ok) throw new Error('mirror');
    const command = {
      original,
      reversal: mirror.value,
      reason: 'oops',
      posting: await f.posting('2026-07-11'),
    };
    const reversed = await f.journals.reverse(command);
    expect(reversed.ok && reversed.value.original).toMatchObject({ status: 'reversed' });
    expect(reversed.ok && reversed.value.original.snapshot().reversedByJournalId).toBe(
      mirror.value.id,
    );
    expect(reversed.ok && reversed.value.reversal.snapshot()).toMatchObject({
      status: 'posted',
      reversesJournalId: original.id,
      sourceType: 'reversal',
      sourceId: original.id,
    });
    expect(
      reversed.ok && reversed.value.reversal.lines.map((l) => [l.debit.amount, l.credit.amount]),
    ).toEqual([
      [0n, 1_000n],
      [1_000n, 0n],
    ]);
    const twice = await f.journals.reverse(command);
    expect(!twice.ok && twice.error.code).toBe('ACCT_JOURNAL_ALREADY_REVERSED');
  });

  it('refuses a reversal into a locked period and leaves the original posted', async () => {
    const f = await factory();
    const original = mustPost(
      await f.journals.post(f.draft('2026-08-10', 10), await f.posting('2026-08-10')),
    );
    const options = await f.posting('2026-09-01');
    await f.lockPeriodOf('2026-09-01');
    const mirror = original.reverse({
      id: f.newJournalId(),
      journalDate: isoDate('2026-09-01'),
      reason: 'late',
      createdBy: f.actorId,
      createdAt: new Date(),
    });
    if (!mirror.ok) throw new Error('mirror');
    const refused = await f.journals.reverse({
      original,
      reversal: mirror.value,
      reason: 'late',
      posting: options,
    });
    expect(!refused.ok && refused.error.code).toBe('ACCT_PERIOD_LOCKED');
    const stored = await f.journals.findById(f.organizationId, original.id);
    expect(stored.ok && stored.value?.status).toBe('posted');
  });
};

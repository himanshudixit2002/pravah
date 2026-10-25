import { CommonErrors, err, ok, type Result } from '@pravah/kernel';

export const JOURNAL_STATUSES = ['draft', 'pending_approval', 'posted', 'reversed'] as const;
export type JournalStatus = (typeof JOURNAL_STATUSES)[number];

export const JOURNAL_EVENTS = ['submit', 'approve', 'reject', 'post', 'reverse'] as const;
export type JournalEvent = (typeof JOURNAL_EVENTS)[number];

/**
 * draft -> pending_approval (submit) -> posted (approve); draft -> posted (post);
 * pending_approval -> draft (reject); posted -> reversed (reverse). Posted and reversed journals never change.
 */
export const JOURNAL_TRANSITIONS: Readonly<
  Record<JournalStatus, Partial<Readonly<Record<JournalEvent, JournalStatus>>>>
> = {
  draft: { submit: 'pending_approval', post: 'posted' },
  pending_approval: { approve: 'posted', reject: 'draft' },
  posted: { reverse: 'reversed' },
  reversed: {},
};

export function canTransitionJournal(from: JournalStatus, event: JournalEvent): boolean {
  return JOURNAL_TRANSITIONS[from][event] !== undefined;
}

export function transitionJournal(from: JournalStatus, event: JournalEvent): Result<JournalStatus> {
  const to = JOURNAL_TRANSITIONS[from][event];
  return to === undefined
    ? err(CommonErrors.InvalidStateTransition({ from, event, entity: 'journal' }))
    : ok(to);
}

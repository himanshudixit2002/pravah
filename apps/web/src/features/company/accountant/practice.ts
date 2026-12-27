import { type AccountingStatusDto } from '@pravah/accounting';

/**
 * The practice view's model: one row per client with the flags an accountant acts on. Pure, so
 * the ordering and the flag rules are tested without a server.
 */
export interface ClientRow {
  readonly slug: string;
  readonly name: string;
  readonly roleKey: string;
  readonly planCode: string;
  /** `null` when the member cannot read the books (no `ledger.view`) or the read failed. */
  readonly status: AccountingStatusDto | null;
}

export interface ClientFlags {
  readonly pendingApprovals: number;
  readonly draftJournals: number;
  readonly unlockedPastPeriods: number;
  readonly unreconciledAccounts: number;
  readonly unmatchedLines: number;
}

export function flagsOf(status: AccountingStatusDto): ClientFlags {
  const unreconciled = status.bankAccounts.filter(
    (account) => account.unmatchedLines > 0 || account.lastReconciliationBalanced === false,
  );
  return {
    pendingApprovals: status.pendingApprovals,
    draftJournals: status.draftJournals,
    unlockedPastPeriods: status.unlockedPastPeriods,
    unreconciledAccounts: unreconciled.length,
    unmatchedLines: status.bankAccounts.reduce((sum, account) => sum + account.unmatchedLines, 0),
  };
}

/** How much needs attention: open periods and unreconciled banks weigh most, drafts least. */
export function attentionScore(flags: ClientFlags): number {
  return (
    flags.unlockedPastPeriods * 3 +
    flags.unreconciledAccounts * 3 +
    flags.pendingApprovals * 2 +
    flags.draftJournals
  );
}

/** Clients needing the most attention first, then alphabetically; unreadable books last. */
export function sortClients(rows: readonly ClientRow[]): ClientRow[] {
  const score = (row: ClientRow) => (row.status === null ? -1 : attentionScore(flagsOf(row.status)));
  return [...rows].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}

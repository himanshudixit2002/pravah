import { Money, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type IsoDate } from '../../domain/dates';
import { type AccountId } from '../../domain/ids';
import { JOURNAL_SOURCE_TYPES, type JournalProps } from '../../domain/journal';
import { type PartyType } from '../../domain/journal-line';
import {
  type BalanceQuery,
  type LedgerEntryQuery,
  type ReportReadModel,
  type AccountingSettingsReader,
} from '../../domain/ports';
import {
  type AccountBalanceRow,
  type LedgerEntry,
  type MonthlyMovementRow,
  type PartyEntry,
} from '../../domain/reports';
import { type AccountingSettings } from '../../domain/settings';
import { type InMemoryAccountingDatabase } from './database';

/** Computes every report input from the posted journals in memory. */
export class InMemoryReportReadModel implements ReportReadModel {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  private journals(organizationId: OrganizationId, includeClosing: boolean): JournalProps[] {
    return this.db
      .postedJournalsOf(organizationId)
      .filter((j) => includeClosing || j.sourceType !== JOURNAL_SOURCE_TYPES.closing);
  }

  accountBalances(
    organizationId: OrganizationId,
    query: BalanceQuery,
  ): AsyncResult<readonly AccountBalanceRow[]> {
    const currency = this.db.settingsOf(organizationId).currency;
    const rows = new Map<AccountId, { od: Money; oc: Money; d: Money; c: Money }>();
    for (const journal of this.journals(organizationId, query.includeClosing)) {
      if (journal.journalDate > query.to) continue;
      const opening = query.from !== null && journal.journalDate < query.from;
      for (const line of journal.lines) {
        if (query.branchId !== null && (line.branchId ?? journal.branchId) !== query.branchId)
          continue;
        const row = rows.get(line.accountId) ?? {
          od: Money.zero(currency),
          oc: Money.zero(currency),
          d: Money.zero(currency),
          c: Money.zero(currency),
        };
        if (opening) {
          row.od = row.od.add(line.debit);
          row.oc = row.oc.add(line.credit);
        } else {
          row.d = row.d.add(line.debit);
          row.c = row.c.add(line.credit);
        }
        rows.set(line.accountId, row);
      }
    }
    return Promise.resolve(
      ok(
        [...rows.entries()].map(([accountId, r]) => ({
          accountId,
          openingDebit: r.od,
          openingCredit: r.oc,
          debit: r.d,
          credit: r.c,
        })),
      ),
    );
  }

  monthlyMovements(
    organizationId: OrganizationId,
    query: BalanceQuery,
  ): AsyncResult<readonly MonthlyMovementRow[]> {
    const currency = this.db.settingsOf(organizationId).currency;
    const rows = new Map<string, MonthlyMovementRow>();
    for (const journal of this.journals(organizationId, query.includeClosing)) {
      if (
        journal.journalDate > query.to ||
        (query.from !== null && journal.journalDate < query.from)
      )
        continue;
      const month = journal.journalDate.slice(0, 7);
      for (const line of journal.lines) {
        if (query.branchId !== null && (line.branchId ?? journal.branchId) !== query.branchId)
          continue;
        const key = `${line.accountId}|${month}`;
        const row = rows.get(key) ?? {
          accountId: line.accountId,
          month,
          debit: Money.zero(currency),
          credit: Money.zero(currency),
        };
        rows.set(key, {
          ...row,
          debit: row.debit.add(line.debit),
          credit: row.credit.add(line.credit),
        });
      }
    }
    return Promise.resolve(ok([...rows.values()]));
  }

  ledgerEntries(
    organizationId: OrganizationId,
    query: LedgerEntryQuery,
  ): AsyncResult<readonly LedgerEntry[]> {
    const entries: LedgerEntry[] = [];
    for (const journal of this.journals(organizationId, query.includeClosing ?? false)) {
      if (journal.journalDate < query.from || journal.journalDate > query.to) continue;
      if (query.sourceTypes !== undefined && !query.sourceTypes.includes(journal.sourceType ?? ''))
        continue;
      for (const line of journal.lines) {
        if (query.accountId !== undefined && line.accountId !== query.accountId) continue;
        if (query.branchId != null && (line.branchId ?? journal.branchId) !== query.branchId)
          continue;
        if (query.partyType !== undefined && line.partyType !== query.partyType) continue;
        if (query.partyId !== undefined && line.partyId !== query.partyId) continue;
        entries.push(toEntry(journal, line));
      }
    }
    return Promise.resolve(ok(entries));
  }

  partyEntries(
    organizationId: OrganizationId,
    partyType: PartyType,
    asOf: IsoDate,
    partyId?: string,
  ): AsyncResult<readonly PartyEntry[]> {
    const controlKey = partyType === 'customer' ? 'ar' : 'ap';
    const control = [...this.db.accounts.values()].find(
      (a) => a.organizationId === organizationId && a.systemKey === controlKey,
    );
    const entries: PartyEntry[] = [];
    for (const journal of this.journals(organizationId, true)) {
      if (journal.journalDate > asOf) continue;
      for (const line of journal.lines) {
        if (line.partyType !== partyType || line.partyId === null) continue;
        if (control && line.accountId !== control.id) continue;
        if (partyId !== undefined && line.partyId !== partyId) continue;
        entries.push({
          partyId: line.partyId,
          journalId: journal.id,
          journalNumber: journal.number,
          journalDate: journal.journalDate,
          sourceType: journal.sourceType,
          sourceId: journal.sourceId,
          narration: journal.narration,
          debit: line.debit,
          credit: line.credit,
        });
      }
    }
    return Promise.resolve(ok(entries));
  }

  firstJournalDate(organizationId: OrganizationId): AsyncResult<IsoDate | null> {
    const dates = this.db
      .postedJournalsOf(organizationId)
      .map((j) => j.journalDate)
      .sort();
    return Promise.resolve(ok(dates[0] ?? null));
  }
}

function toEntry(journal: JournalProps, line: JournalProps['lines'][number]): LedgerEntry {
  return {
    journalId: journal.id,
    journalNumber: journal.number,
    journalDate: journal.journalDate,
    journalStatus: journal.status,
    narration: journal.narration,
    sourceType: journal.sourceType,
    sourceId: journal.sourceId,
    lineNo: line.lineNo,
    accountId: line.accountId,
    debit: line.debit,
    credit: line.credit,
    branchId: line.branchId ?? journal.branchId,
    partyType: line.partyType,
    partyId: line.partyId,
    taxType: line.taxType,
    taxRateBasisPoints: line.taxRateBasisPoints,
    lineNarration: line.narration,
  };
}

/** Settings per organisation; tests call `set` to opt into approval or loyalty accrual. */
export class InMemoryAccountingSettingsReader implements AccountingSettingsReader {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  get(organizationId: OrganizationId): AsyncResult<AccountingSettings> {
    return Promise.resolve(ok(this.db.settingsOf(organizationId)));
  }

  set(organizationId: OrganizationId, settings: Partial<AccountingSettings>): void {
    this.db.settings.set(organizationId, { ...this.db.settingsOf(organizationId), ...settings });
  }
}

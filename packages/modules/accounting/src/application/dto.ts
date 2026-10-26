import { Money } from '@pravah/kernel';
import { type Account } from '../domain/account';
import {
  type BankAccount,
  type BankStatementLine,
  type Reconciliation,
  type StatementImport,
} from '../domain/bank';
import { type ReconciliationRule } from '../domain/reconciliation-rule';
import { type AccountingSettings } from '../domain/settings';
import { type Budget, budgetTotal } from '../domain/budget';
import { type FixedAsset, type ScheduleEntry } from '../domain/fixed-asset';
import { type Journal } from '../domain/journal';
import { type JournalLine } from '../domain/journal-line';
import { type AccountingPeriod, type FiscalYear } from '../domain/period';
import { formatSchedule, type RecurringJournal } from '../domain/recurring';
import { type LedgerEntry, type PartyEntry, type ReportSection } from '../domain/reports';
import { type AccountDto } from '../contracts/accounts';
import { type FixedAssetDto, type ScheduleEntryDto } from '../contracts/assets';
import {
  type BankAccountDto,
  type ReconciliationDto,
  type ReconciliationRuleDto,
  type StatementImportDto,
  type StatementLineDto,
} from '../contracts/banking';
import { type BudgetDto } from '../contracts/budgets';
import { type MoneyDto } from '../contracts/common';
import {
  type JournalDto,
  type JournalLineDto,
  type RecurringJournalDto,
} from '../contracts/journals';
import { type FiscalYearDto, type PeriodDto } from '../contracts/periods';
import { type LedgerEntryDto, type ReportSectionDto } from '../contracts/reports';
import { type AccountingSettingsDto } from '../contracts/settings';

export const toMoneyDto = (m: Money): MoneyDto => ({
  amount: m.amount.toString(),
  currency: m.currency.code,
});
const iso = (d: Date): string => d.toISOString();
const isoOrNull = (d: Date | null): string | null => (d === null ? null : d.toISOString());
const bpOrNull = (bp: bigint | null): string | null => (bp === null ? null : bp.toString());

export function toAccountDto(a: Account): AccountDto {
  return {
    id: a.id,
    organizationId: a.organizationId,
    code: a.code,
    name: a.name,
    type: a.type,
    groupKey: a.groupKey,
    parentId: a.parentId,
    isSystem: a.isSystem,
    systemKey: a.systemKey,
    normalBalance: a.normalBalance,
    isBank: a.isBank,
    isCash: a.isCash,
    currency: a.currency,
    isActive: a.isActive,
    version: a.version,
    createdAt: iso(a.createdAt),
    updatedAt: iso(a.updatedAt),
  };
}

export function toJournalLineDto(l: JournalLine): JournalLineDto {
  return {
    lineNo: l.lineNo,
    accountId: l.accountId,
    debit: toMoneyDto(l.debit),
    credit: toMoneyDto(l.credit),
    branchId: l.branchId,
    partyType: l.partyType,
    partyId: l.partyId,
    taxType: l.taxType,
    taxRateBasisPoints: bpOrNull(l.taxRateBasisPoints),
    narration: l.narration,
  };
}

export function toJournalDto(journal: Journal): JournalDto {
  const p = journal.snapshot();
  return {
    id: p.id,
    organizationId: p.organizationId,
    number: p.number,
    journalDate: p.journalDate,
    periodId: p.periodId,
    status: p.status,
    sourceType: p.sourceType,
    sourceId: p.sourceId,
    narration: p.narration,
    branchId: p.branchId,
    currency: p.currency,
    lines: p.lines.map(toJournalLineDto),
    totalDebit: toMoneyDto(journal.totalDebit()),
    totalCredit: toMoneyDto(journal.totalCredit()),
    postedAt: isoOrNull(p.postedAt),
    postedBy: p.postedBy,
    reversedByJournalId: p.reversedByJournalId,
    reversesJournalId: p.reversesJournalId,
    attachmentFileIds: [...p.attachmentFileIds],
    createdBy: p.createdBy,
    version: p.version,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
  };
}

export function toRecurringJournalDto(r: RecurringJournal): RecurringJournalDto {
  return {
    id: r.id,
    organizationId: r.organizationId,
    name: r.name,
    narration: r.template.narration,
    branchId: r.template.branchId,
    currency: r.template.currency,
    lines: r.template.lines.map((l) => ({
      accountId: l.accountId,
      debit: toMoneyDto(l.debit ?? zeroOf(r.template.currency, l.credit)),
      credit: toMoneyDto(l.credit ?? zeroOf(r.template.currency, l.debit)),
      branchId: l.branchId ?? null,
      partyType: l.partyType ?? null,
      partyId: l.partyId ?? null,
      taxType: l.taxType ?? null,
      taxRateBasisPoints: bpOrNull(l.taxRateBasisPoints ?? null),
      narration: l.narration ?? null,
    })),
    schedule: formatSchedule(r.schedule),
    startDate: r.startDate,
    nextRunAt: r.nextRunAt,
    lastRunAt: r.lastRunAt,
    isActive: r.isActive,
    version: r.version,
  };
}

function zeroOf(currency: string, other: Money | null | undefined): Money {
  // A line input always has one side; the other is reported as zero in that currency.
  return other ? Money.zero(other.currency.code) : Money.zero(currency);
}

export function toFiscalYearDto(fy: FiscalYear): FiscalYearDto {
  return {
    id: fy.id,
    organizationId: fy.organizationId,
    label: fy.label,
    startDate: fy.startDate,
    endDate: fy.endDate,
    status: fy.status,
    closedAt: isoOrNull(fy.closedAt),
    closingJournalId: fy.closingJournalId,
    version: fy.version,
  };
}

export function toPeriodDto(p: AccountingPeriod): PeriodDto {
  return {
    id: p.id,
    organizationId: p.organizationId,
    fiscalYearId: p.fiscalYearId,
    startDate: p.startDate,
    endDate: p.endDate,
    status: p.status,
    lockedBy: p.lockedBy,
    lockedAt: isoOrNull(p.lockedAt),
    version: p.version,
  };
}

export function toBankAccountDto(b: BankAccount): BankAccountDto {
  return {
    id: b.id,
    organizationId: b.organizationId,
    accountId: b.accountId,
    name: b.name,
    bankName: b.bankName,
    accountNumberMasked: b.accountNumberMasked,
    ifsc: b.ifsc,
    upiId: b.upiId,
    openingBalance: toMoneyDto(b.openingBalance),
    currency: b.currency,
    isPettyCash: b.isPettyCash,
    version: b.version,
  };
}

export function toStatementLineDto(l: BankStatementLine): StatementLineDto {
  return {
    id: l.id,
    importId: l.importId,
    bankAccountId: l.bankAccountId,
    txnDate: l.txnDate,
    narration: l.narration,
    debit: toMoneyDto(l.debit),
    credit: toMoneyDto(l.credit),
    balance: l.balance === null ? null : toMoneyDto(l.balance),
    status: l.status,
    matchedJournalId: l.matchedJournalId,
    matchedPaymentId: l.matchedPaymentId,
    categoryAccountId: l.categoryAccountId,
    partyType: l.partyType,
    partyId: l.partyId,
    fingerprint: l.fingerprint,
  };
}

export function toStatementImportDto(i: StatementImport): StatementImportDto {
  return {
    id: i.id,
    bankAccountId: i.bankAccountId,
    fileId: i.fileId,
    importedRows: i.importedRows,
    duplicateRows: i.duplicateRows,
    status: i.status,
  };
}

export function toRuleDto(r: ReconciliationRule): ReconciliationRuleDto {
  return {
    id: r.id,
    organizationId: r.organizationId,
    bankAccountId: r.bankAccountId,
    pattern: r.pattern,
    matchType: r.matchType,
    amount: r.amount === null ? null : toMoneyDto(r.amount),
    amountTolerance: toMoneyDto(r.amountTolerance),
    direction: r.direction,
    accountId: r.accountId,
    partyType: r.partyType,
    partyId: r.partyId,
    priority: r.priority,
    isActive: r.isActive,
    version: r.version,
  };
}

export function toReconciliationDto(r: Reconciliation, unmatchedCount: number): ReconciliationDto {
  return {
    id: r.id,
    organizationId: r.organizationId,
    bankAccountId: r.bankAccountId,
    statementDate: r.statementDate,
    statementBalance: toMoneyDto(r.statementBalance),
    ledgerBalance: toMoneyDto(r.ledgerBalance),
    difference: toMoneyDto(r.difference),
    status: r.status,
    completedAt: isoOrNull(r.completedAt),
    unmatchedCount,
  };
}

export function toBudgetDto(b: Budget): BudgetDto {
  return {
    id: b.id,
    organizationId: b.organizationId,
    fiscalYearId: b.fiscalYearId,
    accountId: b.accountId,
    branchId: b.branchId,
    currency: b.currency,
    periodAmounts: [...b.periodAmounts.entries()]
      .sort(([a], [c]) => a.localeCompare(c))
      .map(([month, amount]) => ({ month, amount: toMoneyDto(amount) })),
    total: toMoneyDto(budgetTotal(b)),
    version: b.version,
  };
}

export function toFixedAssetDto(a: FixedAsset): FixedAssetDto {
  return {
    id: a.id,
    organizationId: a.organizationId,
    name: a.name,
    assetAccountId: a.assetAccountId,
    depreciationAccountId: a.depreciationAccountId,
    accumulatedAccountId: a.accumulatedAccountId,
    cost: toMoneyDto(a.cost),
    salvage: toMoneyDto(a.salvage),
    purchaseDate: a.purchaseDate,
    method: a.method,
    lifeYears: a.lifeYears,
    rateBasisPoints: bpOrNull(a.rateBasisPoints),
    status: a.status,
    disposedAt: a.disposedAt,
    disposalValue: a.disposalValue === null ? null : toMoneyDto(a.disposalValue),
    version: a.version,
  };
}

export function toScheduleEntryDto(e: ScheduleEntry, journalId: string | null): ScheduleEntryDto {
  return {
    periodStart: e.periodStart,
    periodEnd: e.periodEnd,
    fiscalYearLabel: e.fiscalYearLabel,
    openingBookValue: toMoneyDto(e.openingBookValue),
    depreciation: toMoneyDto(e.depreciation),
    closingBookValue: toMoneyDto(e.closingBookValue),
    journalId,
  };
}

export function toSectionDto(s: ReportSection): ReportSectionDto {
  return {
    groupKey: s.groupKey,
    lines: s.lines.map((l) => ({
      accountId: l.accountId,
      code: l.code,
      name: l.name,
      amount: toMoneyDto(l.amount),
    })),
    total: toMoneyDto(s.total),
  };
}

export function toLedgerEntryDto(e: LedgerEntry): LedgerEntryDto {
  return {
    journalId: e.journalId,
    journalNumber: e.journalNumber,
    journalDate: e.journalDate,
    journalStatus: e.journalStatus,
    narration: e.narration,
    sourceType: e.sourceType,
    sourceId: e.sourceId,
    lineNo: e.lineNo,
    accountId: e.accountId,
    debit: toMoneyDto(e.debit),
    credit: toMoneyDto(e.credit),
    branchId: e.branchId,
    partyType: e.partyType,
    partyId: e.partyId,
    taxType: e.taxType,
    taxRateBasisPoints: bpOrNull(e.taxRateBasisPoints),
    lineNarration: e.lineNarration,
  };
}

export function partyEntryDto(e: PartyEntry, runningBalance: Money) {
  return {
    journalId: e.journalId,
    journalNumber: e.journalNumber,
    journalDate: e.journalDate,
    sourceType: e.sourceType,
    sourceId: e.sourceId,
    narration: e.narration,
    debit: toMoneyDto(e.debit),
    credit: toMoneyDto(e.credit),
    runningBalance: toMoneyDto(runningBalance),
  };
}

export function toSettingsDto(
  organizationId: string,
  s: AccountingSettings,
): AccountingSettingsDto {
  return {
    organizationId,
    organizationName: s.organizationName,
    fiscalYearStartMonth: s.fiscalYearStartMonth,
    currency: s.currency,
    timeZone: s.timeZone,
    businessType: s.businessType,
    requireJournalApproval: s.requireJournalApproval,
    loyaltyPointValue: toMoneyDto(s.loyaltyPointValue),
    policyVersion: s.policyVersion,
  };
}

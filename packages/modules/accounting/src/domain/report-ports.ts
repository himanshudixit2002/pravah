import { type AsyncResult, type BranchId, type OrganizationId } from '@pravah/kernel';
import { type IsoDate } from './dates';
import { type AccountId } from './ids';
import { type PartyType } from './journal-line';
import {
  type AccountBalanceRow,
  type LedgerEntry,
  type MonthlyMovementRow,
  type PartyEntry,
} from './reports/types';

export interface BalanceQuery {
  /** `null` means from the beginning of time (no opening balances). */
  readonly from: IsoDate | null;
  readonly to: IsoDate;
  readonly branchId: BranchId | null;
  /** Fiscal-year closing journals net the P&L into retained earnings; reports hide them by default. */
  readonly includeClosing: boolean;
}

export interface LedgerEntryQuery {
  readonly accountId?: AccountId | undefined;
  /** Several accounts at once (tax accounts for the tax summary). */
  readonly accountIds?: readonly AccountId[] | undefined;
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly branchId?: BranchId | null | undefined;
  readonly partyType?: PartyType | undefined;
  readonly partyId?: string | undefined;
  /** Journal source types to include, e.g. `['invoice', 'credit_note']` for the sales register. */
  readonly sourceTypes?: readonly string[] | undefined;
  readonly includeClosing?: boolean | undefined;
}

/** Read side of the ledger: everything the reports need, computed from posted journals. */
export interface ReportReadModel {
  accountBalances(
    organizationId: OrganizationId,
    query: BalanceQuery,
  ): AsyncResult<readonly AccountBalanceRow[]>;
  monthlyMovements(
    organizationId: OrganizationId,
    query: BalanceQuery,
  ): AsyncResult<readonly MonthlyMovementRow[]>;
  ledgerEntries(
    organizationId: OrganizationId,
    query: LedgerEntryQuery,
  ): AsyncResult<readonly LedgerEntry[]>;
  /** Control-account entries (AR or AP) carrying a party, up to and including `asOf`. */
  partyEntries(
    organizationId: OrganizationId,
    partyType: PartyType,
    asOf: IsoDate,
    partyId?: string,
  ): AsyncResult<readonly PartyEntry[]>;
  /** Earliest posted journal date, to validate opening balance imports. */
  firstJournalDate(organizationId: OrganizationId): AsyncResult<IsoDate | null>;
}

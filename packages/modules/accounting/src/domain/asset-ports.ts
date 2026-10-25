import { type AsyncResult, type BranchId, type Money, type OrganizationId } from '@pravah/kernel';
import { type Budget } from './budget';
import { type DepreciationEntry, type FixedAsset } from './fixed-asset';
import {
  type AccountId,
  type BudgetId,
  type FiscalYearId,
  type FixedAssetId,
  type PeriodId,
} from './ids';
import { type Journal } from './journal';
import { type PostJournalOptions } from './ledger-ports';

export interface BudgetRepository {
  find(
    organizationId: OrganizationId,
    fiscalYearId: FiscalYearId,
    accountId: AccountId,
    branchId: BranchId | null,
  ): AsyncResult<Budget | null>;
  findById(organizationId: OrganizationId, id: BudgetId): AsyncResult<Budget | null>;
  list(organizationId: OrganizationId, fiscalYearId: FiscalYearId): AsyncResult<readonly Budget[]>;
  /** Inserts a new budget or replaces the amounts of an existing one (optimistic on `version`). */
  upsert(budget: Budget): AsyncResult<Budget>;
}

export interface FixedAssetRepository {
  findById(organizationId: OrganizationId, id: FixedAssetId): AsyncResult<FixedAsset | null>;
  list(
    organizationId: OrganizationId,
    options?: { readonly status?: FixedAsset['status'] | undefined },
  ): AsyncResult<readonly FixedAsset[]>;
  create(input: {
    readonly asset: FixedAsset;
    /** Optional acquisition journal (Dr asset account, Cr bank / payable). */
    readonly acquisitionJournal: Journal | null;
    readonly posting: PostJournalOptions | null;
  }): AsyncResult<FixedAsset>;
  listDepreciationEntries(
    organizationId: OrganizationId,
    assetId: FixedAssetId,
  ): AsyncResult<readonly DepreciationEntry[]>;
  /**
   * Posts the depreciation journal and records the entry for the period atomically. The database
   * refuses a second entry for the same period and depreciation beyond cost minus salvage.
   */
  recordDepreciation(input: {
    readonly asset: FixedAsset;
    readonly periodId: PeriodId;
    readonly amount: Money;
    readonly journal: Journal;
    readonly posting: PostJournalOptions;
  }): AsyncResult<{ readonly entry: DepreciationEntry; readonly journal: Journal }>;
  /** Marks the asset disposed (optimistic on the stored version) and posts the disposal journal. */
  dispose(input: {
    /** The asset after `disposeAsset`: status disposed, version bumped by one. */
    readonly asset: FixedAsset;
    readonly journal: Journal;
    readonly posting: PostJournalOptions;
  }): AsyncResult<{ readonly asset: FixedAsset; readonly journal: Journal }>;
}

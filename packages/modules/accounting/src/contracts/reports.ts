import { z } from 'zod';
import { AGING_BUCKETS } from '../domain/reports/aging';
import { TAX_DIRECTIONS } from '../domain/reports/tax-summary';
import {
  AccountTypeSchema,
  BasisPointsSchema,
  IsoDateSchema,
  JournalStatusSchema,
  MoneyDtoSchema,
  PartyTypeSchema,
  TaxTypeSchema,
  UuidSchema,
} from './common';

export const ReportRangeInputSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  branchId: UuidSchema.nullable().default(null),
  /** Include fiscal-year closing journals (post-closing view). */
  includeClosing: z.boolean().default(false),
});
export type ReportRangeInput = z.input<typeof ReportRangeInputSchema>;

export const AsOfInputSchema = z.object({
  asOf: IsoDateSchema,
  branchId: UuidSchema.nullable().default(null),
});
export type AsOfInput = z.input<typeof AsOfInputSchema>;

/** Every report row carries the account id so the UI can drill into its general ledger. */
export const ReportLineDtoSchema = z.object({
  accountId: UuidSchema,
  code: z.string(),
  name: z.string(),
  amount: MoneyDtoSchema,
});
export const ReportSectionDtoSchema = z.object({
  groupKey: z.string(),
  lines: z.array(ReportLineDtoSchema),
  total: MoneyDtoSchema,
});
export type ReportSectionDto = z.infer<typeof ReportSectionDtoSchema>;

export const TrialBalanceRowDtoSchema = z.object({
  accountId: UuidSchema,
  code: z.string(),
  name: z.string(),
  type: AccountTypeSchema,
  groupKey: z.string(),
  openingDebit: MoneyDtoSchema,
  openingCredit: MoneyDtoSchema,
  debit: MoneyDtoSchema,
  credit: MoneyDtoSchema,
  closingDebit: MoneyDtoSchema,
  closingCredit: MoneyDtoSchema,
});
export const TrialBalanceDtoSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  rows: z.array(TrialBalanceRowDtoSchema),
  totals: z.object({
    openingDebit: MoneyDtoSchema,
    openingCredit: MoneyDtoSchema,
    debit: MoneyDtoSchema,
    credit: MoneyDtoSchema,
    closingDebit: MoneyDtoSchema,
    closingCredit: MoneyDtoSchema,
  }),
  isBalanced: z.boolean(),
});
export type TrialBalanceDto = z.infer<typeof TrialBalanceDtoSchema>;

export const ProfitAndLossDtoSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  income: z.array(ReportSectionDtoSchema),
  expenses: z.array(ReportSectionDtoSchema),
  totalIncome: MoneyDtoSchema,
  totalExpenses: MoneyDtoSchema,
  netProfit: MoneyDtoSchema,
});
export type ProfitAndLossDto = z.infer<typeof ProfitAndLossDtoSchema>;

export const BalanceSheetDtoSchema = z.object({
  asOf: IsoDateSchema,
  assets: z.array(ReportSectionDtoSchema),
  liabilities: z.array(ReportSectionDtoSchema),
  equity: z.array(ReportSectionDtoSchema),
  currentEarnings: MoneyDtoSchema,
  totalAssets: MoneyDtoSchema,
  totalLiabilities: MoneyDtoSchema,
  totalEquity: MoneyDtoSchema,
  isBalanced: z.boolean(),
});
export type BalanceSheetDto = z.infer<typeof BalanceSheetDtoSchema>;

const CashFlowSectionDtoSchema = z.object({
  lines: z.array(ReportLineDtoSchema),
  total: MoneyDtoSchema,
});
export const CashFlowDtoSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  netProfit: MoneyDtoSchema,
  depreciation: MoneyDtoSchema,
  workingCapital: CashFlowSectionDtoSchema,
  operating: MoneyDtoSchema,
  investing: CashFlowSectionDtoSchema,
  financing: CashFlowSectionDtoSchema,
  netChange: MoneyDtoSchema,
  openingCash: MoneyDtoSchema,
  closingCash: MoneyDtoSchema,
  reconciles: z.boolean(),
});
export type CashFlowDto = z.infer<typeof CashFlowDtoSchema>;

export const LedgerEntryDtoSchema = z.object({
  journalId: UuidSchema,
  journalNumber: z.string().nullable(),
  journalDate: IsoDateSchema,
  journalStatus: JournalStatusSchema,
  narration: z.string(),
  sourceType: z.string().nullable(),
  sourceId: z.string().nullable(),
  lineNo: z.number().int(),
  accountId: UuidSchema,
  debit: MoneyDtoSchema,
  credit: MoneyDtoSchema,
  branchId: UuidSchema.nullable(),
  partyType: PartyTypeSchema.nullable(),
  partyId: z.string().nullable(),
  taxType: TaxTypeSchema.nullable(),
  taxRateBasisPoints: BasisPointsSchema.nullable(),
  lineNarration: z.string().nullable(),
});
export type LedgerEntryDto = z.infer<typeof LedgerEntryDtoSchema>;

export const GeneralLedgerInputSchema = ReportRangeInputSchema.extend({ accountId: UuidSchema });
export type GeneralLedgerInput = z.input<typeof GeneralLedgerInputSchema>;

export const GeneralLedgerDtoSchema = z.object({
  accountId: UuidSchema,
  from: IsoDateSchema,
  to: IsoDateSchema,
  openingBalance: MoneyDtoSchema,
  lines: z.array(z.object({ entry: LedgerEntryDtoSchema, runningBalance: MoneyDtoSchema })),
  totalDebit: MoneyDtoSchema,
  totalCredit: MoneyDtoSchema,
  closingBalance: MoneyDtoSchema,
});
export type GeneralLedgerDto = z.infer<typeof GeneralLedgerDtoSchema>;

export const DayBookDtoSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  days: z.array(
    z.object({
      date: IsoDateSchema,
      total: MoneyDtoSchema,
      journals: z.array(
        z.object({
          journalId: UuidSchema,
          journalNumber: z.string().nullable(),
          journalDate: IsoDateSchema,
          narration: z.string(),
          sourceType: z.string().nullable(),
          sourceId: z.string().nullable(),
          total: MoneyDtoSchema,
          lines: z.array(LedgerEntryDtoSchema),
        }),
      ),
    }),
  ),
});
export type DayBookDto = z.infer<typeof DayBookDtoSchema>;

export const RegisterDtoSchema = z.object({
  kind: z.enum(['sales', 'purchase']),
  from: IsoDateSchema,
  to: IsoDateSchema,
  rows: z.array(
    z.object({
      journalId: UuidSchema,
      journalNumber: z.string().nullable(),
      journalDate: IsoDateSchema,
      sourceType: z.string().nullable(),
      sourceId: z.string().nullable(),
      partyId: z.string().nullable(),
      narration: z.string(),
      /** A voided document stays listed for the audit trail but counts in no total. */
      isReversed: z.boolean(),
      taxable: MoneyDtoSchema,
      tax: MoneyDtoSchema,
      total: MoneyDtoSchema,
    }),
  ),
  taxable: MoneyDtoSchema,
  tax: MoneyDtoSchema,
  total: MoneyDtoSchema,
});
export type RegisterDto = z.infer<typeof RegisterDtoSchema>;

export const TaxSummaryDtoSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  rows: z.array(
    z.object({
      direction: z.enum(TAX_DIRECTIONS),
      taxType: TaxTypeSchema.nullable(),
      rateBasisPoints: BasisPointsSchema.nullable(),
      amount: MoneyDtoSchema,
    }),
  ),
  output: MoneyDtoSchema,
  input: MoneyDtoSchema,
  netPayable: MoneyDtoSchema,
});
export type TaxSummaryDto = z.infer<typeof TaxSummaryDtoSchema>;

export const AgingInputSchema = z.object({
  partyType: PartyTypeSchema,
  asOf: IsoDateSchema,
});
export type AgingInput = z.input<typeof AgingInputSchema>;

const BucketsDtoSchema = z.object(
  Object.fromEntries(AGING_BUCKETS.map((b) => [b, MoneyDtoSchema])) as Record<
    (typeof AGING_BUCKETS)[number],
    typeof MoneyDtoSchema
  >,
);
export const AgingDtoSchema = z.object({
  partyType: PartyTypeSchema,
  asOf: IsoDateSchema,
  parties: z.array(
    z.object({
      partyId: z.string(),
      buckets: BucketsDtoSchema,
      total: MoneyDtoSchema,
      openItems: z.array(
        z.object({
          journalId: UuidSchema,
          journalNumber: z.string().nullable(),
          sourceType: z.string().nullable(),
          sourceId: z.string().nullable(),
          date: IsoDateSchema,
          ageDays: z.number().int(),
          bucket: z.enum(AGING_BUCKETS),
          outstanding: MoneyDtoSchema,
        }),
      ),
    }),
  ),
  buckets: BucketsDtoSchema,
  total: MoneyDtoSchema,
});
export type AgingDto = z.infer<typeof AgingDtoSchema>;

export const PartyStatementInputSchema = z.object({
  partyType: PartyTypeSchema,
  partyId: UuidSchema,
  from: IsoDateSchema,
  to: IsoDateSchema,
});
export type PartyStatementInput = z.input<typeof PartyStatementInputSchema>;

export const PartyStatementDtoSchema = z.object({
  partyType: PartyTypeSchema,
  partyId: z.string(),
  from: IsoDateSchema,
  to: IsoDateSchema,
  openingBalance: MoneyDtoSchema,
  lines: z.array(
    z.object({
      journalId: UuidSchema,
      journalNumber: z.string().nullable(),
      journalDate: IsoDateSchema,
      sourceType: z.string().nullable(),
      sourceId: z.string().nullable(),
      narration: z.string(),
      debit: MoneyDtoSchema,
      credit: MoneyDtoSchema,
      runningBalance: MoneyDtoSchema,
    }),
  ),
  closingBalance: MoneyDtoSchema,
});
export type PartyStatementDto = z.infer<typeof PartyStatementDtoSchema>;

export const ExpensesByCategoryDtoSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  sections: z.array(ReportSectionDtoSchema),
  total: MoneyDtoSchema,
});
export type ExpensesByCategoryDto = z.infer<typeof ExpensesByCategoryDtoSchema>;

export const ComparePeriodsInputSchema = z.object({
  current: z.object({ from: IsoDateSchema, to: IsoDateSchema }),
  previous: z.object({ from: IsoDateSchema, to: IsoDateSchema }),
  branchId: UuidSchema.nullable().default(null),
});
export type ComparePeriodsInput = z.input<typeof ComparePeriodsInputSchema>;

const ComparisonLineDtoSchema = z.object({
  accountId: UuidSchema,
  code: z.string(),
  name: z.string(),
  current: MoneyDtoSchema,
  previous: MoneyDtoSchema,
  change: MoneyDtoSchema,
  changeBasisPoints: BasisPointsSchema.nullable(),
});
export const PeriodComparisonDtoSchema = z.object({
  income: z.array(ComparisonLineDtoSchema),
  expenses: z.array(ComparisonLineDtoSchema),
  netProfit: z.object({
    current: MoneyDtoSchema,
    previous: MoneyDtoSchema,
    change: MoneyDtoSchema,
  }),
});
export type PeriodComparisonDto = z.infer<typeof PeriodComparisonDtoSchema>;

/** The flags the accountant workspace shows per client. */
export const AccountingStatusDtoSchema = z.object({
  asOf: IsoDateSchema,
  pendingApprovals: z.number().int(),
  draftJournals: z.number().int(),
  unlockedPastPeriods: z.number().int(),
  oldestUnlockedPeriodStart: IsoDateSchema.nullable(),
  bankAccounts: z.array(
    z.object({
      bankAccountId: UuidSchema,
      name: z.string(),
      unmatchedLines: z.number().int(),
      lastReconciledDate: IsoDateSchema.nullable(),
      lastReconciliationBalanced: z.boolean().nullable(),
    }),
  ),
});
export type AccountingStatusDto = z.infer<typeof AccountingStatusDtoSchema>;

export const AccountingStatusInputSchema = z.object({ asOf: IsoDateSchema.optional() });
export type AccountingStatusInput = z.input<typeof AccountingStatusInputSchema>;

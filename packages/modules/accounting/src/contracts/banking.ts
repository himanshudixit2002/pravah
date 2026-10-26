import { z } from 'zod';
import {
  RECONCILIATION_STATUSES,
  STATEMENT_IMPORT_STATUSES,
  STATEMENT_LINE_STATUSES,
} from '../domain/bank';
import {
  MAX_RULE_PATTERN_LENGTH,
  RULE_DIRECTIONS,
  RULE_MATCH_TYPES,
} from '../domain/reconciliation-rule';
import {
  CurrencySchema,
  IsoDateSchema,
  MoneyDtoSchema,
  PartyTypeSchema,
  UuidSchema,
} from './common';
import { JournalDtoSchema } from './journals';

export const BankAccountDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  accountId: UuidSchema,
  name: z.string(),
  bankName: z.string().nullable(),
  accountNumberMasked: z.string().nullable(),
  ifsc: z.string().nullable(),
  upiId: z.string().nullable(),
  openingBalance: MoneyDtoSchema,
  currency: z.string(),
  isPettyCash: z.boolean(),
  version: z.number().int(),
});
export type BankAccountDto = z.infer<typeof BankAccountDtoSchema>;

export const CreateBankAccountInputSchema = z.object({
  name: z.string().min(1).max(120),
  /** Existing ledger account (asset, bank or cash). When omitted one is created under the bank group. */
  accountId: UuidSchema.nullable().default(null),
  accountCode: z.string().min(1).max(20).optional(),
  bankName: z.string().max(120).nullable().default(null),
  accountNumber: z.string().max(40).nullable().default(null),
  ifsc: z
    .string()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/)
    .nullable()
    .default(null),
  upiId: z.string().max(100).nullable().default(null),
  openingBalance: MoneyDtoSchema.optional(),
  openingBalanceDate: IsoDateSchema.optional(),
  isPettyCash: z.boolean().default(false),
  currency: CurrencySchema.default('INR'),
});
export type CreateBankAccountInput = z.input<typeof CreateBankAccountInputSchema>;

export const StatementLineDtoSchema = z.object({
  id: UuidSchema,
  importId: UuidSchema,
  bankAccountId: UuidSchema,
  txnDate: IsoDateSchema,
  narration: z.string(),
  debit: MoneyDtoSchema,
  credit: MoneyDtoSchema,
  balance: MoneyDtoSchema.nullable(),
  status: z.enum(STATEMENT_LINE_STATUSES),
  matchedJournalId: UuidSchema.nullable(),
  matchedPaymentId: UuidSchema.nullable(),
  categoryAccountId: UuidSchema.nullable(),
  partyType: PartyTypeSchema.nullable(),
  partyId: z.string().nullable(),
  fingerprint: z.string(),
});
export type StatementLineDto = z.infer<typeof StatementLineDtoSchema>;

export const StatementImportDtoSchema = z.object({
  id: UuidSchema,
  bankAccountId: UuidSchema,
  fileId: UuidSchema.nullable(),
  importedRows: z.number().int(),
  duplicateRows: z.number().int(),
  status: z.enum(STATEMENT_IMPORT_STATUSES),
});
export type StatementImportDto = z.infer<typeof StatementImportDtoSchema>;

/** Header names chosen in the import wizard; each overrides the built-in header aliases. */
export const StatementColumnMappingSchema = z
  .object({
    date: z.string().min(1).max(60),
    narration: z.string().min(1).max(60),
    debit: z.string().min(1).max(60),
    credit: z.string().min(1).max(60),
    balance: z.string().min(1).max(60),
    amount: z.string().min(1).max(60),
  })
  .partial();
export type StatementColumnMappingDto = z.infer<typeof StatementColumnMappingSchema>;

export const ImportBankStatementInputSchema = z.object({
  bankAccountId: UuidSchema,
  format: z.enum(['csv', 'xlsx']).default('csv'),
  content: z.string().min(1).max(5_000_000),
  columns: StatementColumnMappingSchema.default({}),
  fileId: UuidSchema.nullable().default(null),
  /** `preview` parses and flags duplicates; `commit` stores the new lines. */
  mode: z.enum(['preview', 'commit']).default('preview'),
});
export type ImportBankStatementInput = z.input<typeof ImportBankStatementInputSchema>;

export const StatementPreviewRowSchema = z.object({
  txnDate: IsoDateSchema,
  narration: z.string(),
  debit: MoneyDtoSchema,
  credit: MoneyDtoSchema,
  balance: MoneyDtoSchema.nullable(),
  fingerprint: z.string(),
  isDuplicate: z.boolean(),
});

export const ImportBankStatementOutputSchema = z.object({
  mode: z.enum(['preview', 'commit']),
  rows: z.array(StatementPreviewRowSchema),
  newRows: z.number().int(),
  duplicateRows: z.number().int(),
  import: StatementImportDtoSchema.nullable(),
  lines: z.array(StatementLineDtoSchema),
});
export type ImportBankStatementOutput = z.infer<typeof ImportBankStatementOutputSchema>;

export const ReconciliationRuleDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  bankAccountId: UuidSchema.nullable(),
  pattern: z.string(),
  matchType: z.enum(RULE_MATCH_TYPES),
  amount: MoneyDtoSchema.nullable(),
  amountTolerance: MoneyDtoSchema,
  direction: z.enum(RULE_DIRECTIONS).nullable(),
  accountId: UuidSchema,
  partyType: PartyTypeSchema.nullable(),
  partyId: z.string().nullable(),
  priority: z.number().int(),
  isActive: z.boolean(),
  version: z.number().int(),
});
export type ReconciliationRuleDto = z.infer<typeof ReconciliationRuleDtoSchema>;

export const SaveReconciliationRuleInputSchema = z.object({
  id: UuidSchema.optional(),
  bankAccountId: UuidSchema.nullable().default(null),
  pattern: z.string().min(1).max(MAX_RULE_PATTERN_LENGTH),
  matchType: z.enum(RULE_MATCH_TYPES).default('contains'),
  /** Match only lines of this amount (plus or minus `amountTolerance`). */
  amount: MoneyDtoSchema.nullable().default(null),
  amountTolerance: MoneyDtoSchema.nullable().default(null),
  /** `debit` = money out, `credit` = money in; null matches both. */
  direction: z.enum(RULE_DIRECTIONS).nullable().default(null),
  accountId: UuidSchema,
  partyType: PartyTypeSchema.nullable().default(null),
  partyId: UuidSchema.nullable().default(null),
  priority: z.number().int().min(0).max(10_000).default(100),
  isActive: z.boolean().default(true),
});
export type SaveReconciliationRuleInput = z.input<typeof SaveReconciliationRuleInputSchema>;

export const AutoCategorizeInputSchema = z.object({ bankAccountId: UuidSchema });
export type AutoCategorizeInput = z.input<typeof AutoCategorizeInputSchema>;

export const AutoCategorizeOutputSchema = z.object({
  categorized: z.number().int(),
  lines: z.array(StatementLineDtoSchema),
});
export type AutoCategorizeOutput = z.infer<typeof AutoCategorizeOutputSchema>;

export const MatchStatementLineInputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('match_journal'), lineId: UuidSchema, journalId: UuidSchema }),
  z.object({ action: z.literal('match_payment'), lineId: UuidSchema, paymentId: UuidSchema }),
  z.object({
    action: z.literal('categorize'),
    lineId: UuidSchema,
    categoryAccountId: UuidSchema,
    /** Omitted: the counterparty a rule suggested on the line; null clears it. */
    partyType: PartyTypeSchema.nullable().optional(),
    partyId: UuidSchema.nullable().optional(),
    narration: z.string().min(1).max(300).optional(),
  }),
  z.object({ action: z.literal('exclude'), lineId: UuidSchema }),
  z.object({ action: z.literal('unmatch'), lineId: UuidSchema }),
]);
export type MatchStatementLineInput = z.input<typeof MatchStatementLineInputSchema>;

export const MatchStatementLineOutputSchema = z.object({
  line: StatementLineDtoSchema,
  journal: JournalDtoSchema.nullable(),
});
export type MatchStatementLineOutput = z.infer<typeof MatchStatementLineOutputSchema>;

export const ReconciliationDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  bankAccountId: UuidSchema,
  statementDate: IsoDateSchema,
  statementBalance: MoneyDtoSchema,
  ledgerBalance: MoneyDtoSchema,
  difference: MoneyDtoSchema,
  status: z.enum(RECONCILIATION_STATUSES),
  completedAt: z.string().nullable(),
  unmatchedCount: z.number().int(),
});
export type ReconciliationDto = z.infer<typeof ReconciliationDtoSchema>;

export const ReconcileInputSchema = z.object({
  bankAccountId: UuidSchema,
  statementDate: IsoDateSchema,
  statementBalance: MoneyDtoSchema,
});
export type ReconcileInput = z.input<typeof ReconcileInputSchema>;

export const ListStatementLinesInputSchema = z.object({
  bankAccountId: UuidSchema,
  status: z.enum(STATEMENT_LINE_STATUSES).optional(),
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
});
export type ListStatementLinesInput = z.input<typeof ListStatementLinesInputSchema>;

export const BankAccountIdInputSchema = z.object({ bankAccountId: UuidSchema });
export type BankAccountIdInput = z.input<typeof BankAccountIdInputSchema>;

import { z } from 'zod';
import {
  BasisPointsSchema,
  IsoDateSchema,
  JournalStatusSchema,
  MoneyDtoSchema,
  PartyTypeSchema,
  TaxTypeSchema,
  UuidSchema,
} from './common';

export const JournalLineInputSchema = z
  .object({
    accountId: UuidSchema,
    debit: MoneyDtoSchema.nullable().default(null),
    credit: MoneyDtoSchema.nullable().default(null),
    branchId: UuidSchema.nullable().default(null),
    partyType: PartyTypeSchema.nullable().default(null),
    partyId: UuidSchema.nullable().default(null),
    taxType: TaxTypeSchema.nullable().default(null),
    taxRateBasisPoints: BasisPointsSchema.nullable().default(null),
    narration: z.string().max(500).nullable().default(null),
  })
  .refine((l) => (l.debit === null) !== (l.credit === null), 'exactly one of debit or credit');
export type JournalLineInputDto = z.input<typeof JournalLineInputSchema>;

export const JournalLineDtoSchema = z.object({
  lineNo: z.number().int(),
  accountId: UuidSchema,
  debit: MoneyDtoSchema,
  credit: MoneyDtoSchema,
  branchId: UuidSchema.nullable(),
  partyType: PartyTypeSchema.nullable(),
  partyId: z.string().nullable(),
  taxType: TaxTypeSchema.nullable(),
  taxRateBasisPoints: BasisPointsSchema.nullable(),
  narration: z.string().nullable(),
});
export type JournalLineDto = z.infer<typeof JournalLineDtoSchema>;

export const JournalDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  number: z.string().nullable(),
  journalDate: IsoDateSchema,
  periodId: UuidSchema.nullable(),
  status: JournalStatusSchema,
  sourceType: z.string().nullable(),
  sourceId: z.string().nullable(),
  narration: z.string(),
  branchId: UuidSchema.nullable(),
  currency: z.string(),
  lines: z.array(JournalLineDtoSchema),
  totalDebit: MoneyDtoSchema,
  totalCredit: MoneyDtoSchema,
  postedAt: z.string().nullable(),
  postedBy: UuidSchema.nullable(),
  reversedByJournalId: UuidSchema.nullable(),
  reversesJournalId: UuidSchema.nullable(),
  attachmentFileIds: z.array(UuidSchema),
  createdBy: UuidSchema.nullable(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type JournalDto = z.infer<typeof JournalDtoSchema>;

export const PostManualJournalInputSchema = z.object({
  journalDate: IsoDateSchema,
  narration: z.string().min(1).max(500),
  lines: z.array(JournalLineInputSchema).min(2).max(200),
  branchId: UuidSchema.nullable().default(null),
  attachmentFileIds: z.array(UuidSchema).max(10).default([]),
  /** Save as draft without posting (for later approval or editing). */
  saveAsDraft: z.boolean().default(false),
  /** Optional client key: the same key never posts twice. */
  idempotencyKey: z.string().min(1).max(100).optional(),
});
export type PostManualJournalInput = z.input<typeof PostManualJournalInputSchema>;

export const ApproveJournalInputSchema = z.object({
  journalId: UuidSchema,
  expectedVersion: z.number().int().positive().optional(),
});
export type ApproveJournalInput = z.input<typeof ApproveJournalInputSchema>;

/** The checker sends a pending journal back; the reason is for the author (logged, not stored). */
export const RejectJournalInputSchema = z.object({
  journalId: UuidSchema,
  expectedVersion: z.number().int().positive().optional(),
  reason: z.string().min(1).max(300).optional(),
});
export type RejectJournalInput = z.input<typeof RejectJournalInputSchema>;

export const ReverseJournalInputSchema = z.object({
  journalId: UuidSchema,
  journalDate: IsoDateSchema.optional(),
  reason: z.string().min(1).max(300),
});
export type ReverseJournalInput = z.input<typeof ReverseJournalInputSchema>;

export const ListJournalsInputSchema = z.object({
  status: JournalStatusSchema.optional(),
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  sourceType: z.string().optional(),
  branchId: UuidSchema.optional(),
  limit: z.number().int().positive().max(100).optional(),
  cursor: z.string().optional(),
});
export type ListJournalsInput = z.input<typeof ListJournalsInputSchema>;

export const GetJournalInputSchema = z.object({ journalId: UuidSchema });
export type GetJournalInput = z.input<typeof GetJournalInputSchema>;

export const RecurringJournalDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  name: z.string(),
  narration: z.string(),
  branchId: UuidSchema.nullable(),
  currency: z.string(),
  lines: z.array(JournalLineDtoSchema.omit({ lineNo: true })),
  schedule: z.string(),
  startDate: IsoDateSchema,
  nextRunAt: IsoDateSchema,
  lastRunAt: IsoDateSchema.nullable(),
  isActive: z.boolean(),
  version: z.number().int(),
});
export type RecurringJournalDto = z.infer<typeof RecurringJournalDtoSchema>;

export const CreateRecurringJournalInputSchema = z.object({
  name: z.string().min(1).max(120),
  narration: z.string().min(1).max(500),
  lines: z.array(JournalLineInputSchema).min(2).max(200),
  branchId: UuidSchema.nullable().default(null),
  /** `FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=1` */
  schedule: z.string().min(1).max(100),
  startDate: IsoDateSchema,
});
export type CreateRecurringJournalInput = z.input<typeof CreateRecurringJournalInputSchema>;

export const RunRecurringJournalsInputSchema = z.object({
  asOf: IsoDateSchema.optional(),
});
export type RunRecurringJournalsInput = z.input<typeof RunRecurringJournalsInputSchema>;

export const RunRecurringJournalsOutputSchema = z.object({
  posted: z.array(JournalDtoSchema),
  skipped: z.number().int(),
});
export type RunRecurringJournalsOutput = z.infer<typeof RunRecurringJournalsOutputSchema>;

export const ImportOpeningBalancesInputSchema = z.object({
  asOf: IsoDateSchema,
  entries: z
    .array(
      z.object({
        accountId: UuidSchema,
        debit: MoneyDtoSchema.nullable().default(null),
        credit: MoneyDtoSchema.nullable().default(null),
      }),
    )
    .min(1)
    .max(500),
});
export type ImportOpeningBalancesInput = z.input<typeof ImportOpeningBalancesInputSchema>;

export const RecordTransferInputSchema = z.object({
  fromBankAccountId: UuidSchema,
  toBankAccountId: UuidSchema,
  amount: MoneyDtoSchema,
  journalDate: IsoDateSchema,
  narration: z.string().min(1).max(300),
  idempotencyKey: z.string().min(1).max(100).optional(),
});
export type RecordTransferInput = z.input<typeof RecordTransferInputSchema>;

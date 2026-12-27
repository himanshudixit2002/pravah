import { z } from 'zod';
import { CLAIM_METHODS, CLAIM_STATUSES } from '../domain/types';
import {
  ClientHintsSchema,
  DescriptionSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  MoneyDtoSchema,
  PageInputSchema,
  PositiveMoneyInputSchema,
  UuidSchema,
  pageOf,
} from './common';

/** Route 1: the signed QR printed on a platform invoice (no CAPTCHA: the signature is the proof). */
export const SubmitClaimByQrInputSchema = ClientHintsSchema.extend({
  qrPayload: z.string().trim().min(10).max(1000),
  campaignId: UuidSchema.nullable().optional(),
});
export type SubmitClaimByQrInput = z.input<typeof SubmitClaimByQrInputSchema>;

/** Route 2: business + invoice number + amount + date, matched against the business's invoices. */
export const SubmitClaimByInvoiceNumberInputSchema = ClientHintsSchema.extend({
  organizationId: UuidSchema,
  invoiceNumber: z.string().trim().min(1).max(60),
  amount: PositiveMoneyInputSchema,
  invoiceDate: IsoDateSchema,
  campaignId: UuidSchema.nullable().optional(),
  captchaToken: z.string().min(1).max(4096),
});
export type SubmitClaimByInvoiceNumberInput = z.input<typeof SubmitClaimByInvoiceNumberInputSchema>;

/** Route 3: an invoice from other billing software: photo or PDF uploads plus the details. */
export const SubmitExternalClaimInputSchema = SubmitClaimByInvoiceNumberInputSchema.extend({
  fileIds: z.array(UuidSchema).min(1).max(5),
});
export type SubmitExternalClaimInput = z.input<typeof SubmitExternalClaimInputSchema>;

export const RiskFactorDtoSchema = z.object({ key: z.string(), points: z.number().int(), detail: DescriptionSchema });

export const ClaimDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  customerId: UuidSchema,
  campaignId: UuidSchema.nullable(),
  method: z.enum(CLAIM_METHODS),
  invoiceId: UuidSchema.nullable(),
  invoiceNumber: z.string().nullable(),
  invoiceAmount: MoneyDtoSchema.nullable(),
  invoiceDate: IsoDateSchema.nullable(),
  fileIds: z.array(UuidSchema),
  status: z.enum(CLAIM_STATUSES),
  /** Shown to the customer when rejected (always present then). */
  decisionReason: z.string().nullable(),
  submittedAt: IsoDateTimeSchema,
  decidedAt: IsoDateTimeSchema.nullable(),
  version: z.number().int(),
});
export type ClaimDto = z.infer<typeof ClaimDtoSchema>;

/** What reviewers see on top: the risk score and its explanation. */
export const ReviewClaimDtoSchema = ClaimDtoSchema.extend({
  riskScore: z.number().int().min(0).max(100),
  riskFactors: z.array(RiskFactorDtoSchema),
  reviewerId: UuidSchema.nullable(),
});
export type ReviewClaimDto = z.infer<typeof ReviewClaimDtoSchema>;

export const ClaimSubmissionDtoSchema = z.object({
  claim: ClaimDtoSchema,
  requiresReview: z.boolean(),
  /** Rewards granted right away (auto-matched claims), or already granted for this purchase. */
  rewardGrantIds: z.array(UuidSchema),
});
export type ClaimSubmissionDto = z.infer<typeof ClaimSubmissionDtoSchema>;

export const ReviewClaimInputSchema = z.discriminatedUnion('decision', [
  z.object({
    claimId: UuidSchema,
    expectedVersion: z.number().int().positive(),
    decision: z.literal('approve'),
    reason: z.string().trim().max(500).optional(),
  }),
  z.object({
    claimId: UuidSchema,
    expectedVersion: z.number().int().positive(),
    decision: z.literal('reject'),
    reason: z.string().trim().min(3).max(500),
  }),
]);
export type ReviewClaimInput = z.input<typeof ReviewClaimInputSchema>;

export const ClaimRefInputSchema = z.object({ claimId: UuidSchema });
export type ClaimRefInput = z.input<typeof ClaimRefInputSchema>;

export const ListClaimsInputSchema = PageInputSchema;
export type ListClaimsInput = z.input<typeof ListClaimsInputSchema>;
export const ClaimPageDtoSchema = pageOf(ClaimDtoSchema);
export type ClaimPageDto = z.infer<typeof ClaimPageDtoSchema>;
export const ReviewClaimPageDtoSchema = pageOf(ReviewClaimDtoSchema);
export type ReviewClaimPageDto = z.infer<typeof ReviewClaimPageDtoSchema>;

/** Sales from other billing software, so uploaded-invoice claims can be auto-matched. */
export const ImportSalesCsvInputSchema = z.object({
  csv: z.string().min(1).max(5_000_000),
  dryRun: z.boolean().default(false),
});
export type ImportSalesCsvInput = z.input<typeof ImportSalesCsvInputSchema>;

export const ImportSalesResultDtoSchema = z.object({
  dryRun: z.boolean(),
  validRows: z.number().int(),
  inserted: z.number().int(),
  duplicates: z.number().int(),
  errors: z.array(z.object({ rowNumber: z.number().int(), message: z.string() })),
  matchedClaimIds: z.array(UuidSchema),
});
export type ImportSalesResultDto = z.infer<typeof ImportSalesResultDtoSchema>;

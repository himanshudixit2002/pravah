import { z } from 'zod';
import { BreakupRowDtoSchema, CustomerSnapshotDtoSchema, IsoDateSchema, MoneyDtoSchema, QuantityDtoSchema } from './common';
import { INVOICE_STATUSES } from '../domain/invoice-status';

/**
 * Everything the branded PDF needs, in display-ready form. The web app renders it with pdf-lib;
 * this module owns the data so every renderer prints the same GST-compliant facts.
 */
export const InvoicePrintModelSchema = z.object({
  title: z.enum(['Tax Invoice', 'Bill of Supply', 'Proforma Invoice']),
  status: z.enum(INVOICE_STATUSES),
  copyLabel: z.string(),
  seller: z.object({
    legalName: z.string(),
    displayName: z.string(),
    gstin: z.string().nullable(),
    pan: z.string().nullable(),
    stateCode: z.string().nullable(),
    address: z.record(z.string(), z.unknown()),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    logoFileId: z.string().nullable(),
    brandColor: z.string().nullable(),
    branchName: z.string().nullable(),
    signatureFileId: z.string().nullable(),
  }),
  buyer: CustomerSnapshotDtoSchema.nullable(),
  invoice: z.object({
    id: z.string(),
    number: z.string().nullable(),
    issueDate: IsoDateSchema.nullable(),
    dueDate: IsoDateSchema.nullable(),
    placeOfSupply: z.string(),
    placeOfSupplyName: z.string(),
    reverseCharge: z.boolean(),
    paymentTermsDays: z.number().int().nullable(),
  }),
  lines: z.array(
    z.object({
      lineNo: z.number().int(),
      description: z.string(),
      hsnSac: z.string().nullable(),
      quantity: QuantityDtoSchema,
      quantityText: z.string(),
      unitPrice: MoneyDtoSchema,
      unitPriceText: z.string(),
      discountText: z.string(),
      taxableText: z.string(),
      taxRateText: z.string(),
      taxText: z.string(),
      totalText: z.string(),
    }),
  ),
  taxBreakup: z.array(BreakupRowDtoSchema.extend({ taxableText: z.string(), taxText: z.string() })),
  totals: z.array(z.object({ label: z.string(), amount: MoneyDtoSchema, text: z.string() })),
  grandTotal: MoneyDtoSchema,
  grandTotalText: z.string(),
  amountInWords: z.string(),
  payments: z.object({ paidText: z.string(), outstandingText: z.string(), outstanding: MoneyDtoSchema }),
  qr: z.object({ token: z.string(), link: z.string() }).nullable(),
  upiIntent: z.string().nullable(),
  notes: z.string().nullable(),
  terms: z.string().nullable(),
  footerNote: z.string().nullable(),
  reverseChargeNote: z.string().nullable(),
});
export type InvoicePrintModel = z.infer<typeof InvoicePrintModelSchema>;

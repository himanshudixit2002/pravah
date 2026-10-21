import { z } from 'zod';
import { BUCKET_KINDS, DOCUMENT_TYPES, type RateBucket } from '../domain/gst-ledger';
import { NIL_SUPPLY_TYPES, type Gstr1Document, type Gstr1Summary } from '../domain/gstr1';
import { type Gstr1ExportJson } from '../domain/gstr1-export';
import { type Gstr3bHeadPayable, type Gstr3bSummary } from '../domain/gstr3b';
import { type HsnSummary } from '../domain/hsn-summary';
import { type TaxHeads } from '../domain/tax-heads';
import {
  MoneyDtoSchema,
  PeriodSchema,
  QuantityDtoSchema,
  SupplyCategorySchema,
  moneyToDto,
  quantityToDto,
} from './common';

export const GstPeriodInputSchema = z.object({ period: PeriodSchema });
export type GstPeriodInput = z.infer<typeof GstPeriodInputSchema>;

export const ExportGstr1InputSchema = z.object({
  period: PeriodSchema,
  /** The filer's GSTIN; the ledger does not store it. */
  gstin: z.string().length(15),
});
export type ExportGstr1Input = z.infer<typeof ExportGstr1InputSchema>;

export const TaxHeadsDtoSchema = z.object({
  taxable: MoneyDtoSchema,
  igst: MoneyDtoSchema,
  cgst: MoneyDtoSchema,
  sgst: MoneyDtoSchema,
  cess: MoneyDtoSchema,
});
export type TaxHeadsDto = z.infer<typeof TaxHeadsDtoSchema>;

export const RateBucketDtoSchema = TaxHeadsDtoSchema.extend({
  kind: z.enum(BUCKET_KINDS),
  rateBasisPoints: z.number().int(),
});
export type RateBucketDto = z.infer<typeof RateBucketDtoSchema>;

export const Gstr1DocumentDtoSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES),
  documentId: z.string(),
  documentNumber: z.string(),
  issuedAt: z.iso.datetime(),
  placeOfSupply: z.string().nullable(),
  reverseCharge: z.boolean(),
  counterpartyGstin: z.string().nullable(),
  supplyCategory: SupplyCategorySchema,
  value: MoneyDtoSchema,
  items: z.array(RateBucketDtoSchema),
});
export type Gstr1DocumentDto = z.infer<typeof Gstr1DocumentDtoSchema>;

export const HsnSummaryRowDtoSchema = TaxHeadsDtoSchema.extend({
  hsnSac: z.string(),
  description: z.string(),
  uqc: z.string(),
  quantity: QuantityDtoSchema.nullable(),
  rateBasisPoints: z.number().int(),
  documentCount: z.number().int().min(0),
});
export type HsnSummaryRowDto = z.infer<typeof HsnSummaryRowDtoSchema>;

export const HsnSummaryDtoSchema = z.object({
  period: PeriodSchema,
  rows: z.array(HsnSummaryRowDtoSchema),
  totals: TaxHeadsDtoSchema,
});
export type HsnSummaryDto = z.infer<typeof HsnSummaryDtoSchema>;

export const Gstr1SummaryDtoSchema = z.object({
  period: PeriodSchema,
  b2b: z.array(z.object({ gstin: z.string(), documents: z.array(Gstr1DocumentDtoSchema) })),
  b2cl: z.array(
    z.object({ placeOfSupply: z.string(), documents: z.array(Gstr1DocumentDtoSchema) }),
  ),
  b2cs: z.array(
    TaxHeadsDtoSchema.extend({
      placeOfSupply: z.string(),
      supplyType: z.enum(['INTRA', 'INTER']),
      rateBasisPoints: z.number().int(),
    }),
  ),
  exports: z.array(Gstr1DocumentDtoSchema),
  cdnr: z.array(z.object({ gstin: z.string(), documents: z.array(Gstr1DocumentDtoSchema) })),
  cdnur: z.array(Gstr1DocumentDtoSchema),
  nil: z.array(
    z.object({
      supplyType: z.enum(NIL_SUPPLY_TYPES),
      nilRated: MoneyDtoSchema,
      exempt: MoneyDtoSchema,
      nonGst: MoneyDtoSchema,
    }),
  ),
  hsn: HsnSummaryDtoSchema,
  totals: TaxHeadsDtoSchema.extend({
    invoices: z.number().int(),
    creditNotes: z.number().int(),
    debitNotes: z.number().int(),
    value: MoneyDtoSchema,
  }),
});
export type Gstr1SummaryDto = z.infer<typeof Gstr1SummaryDtoSchema>;

export const Gstr3bHeadPayableDtoSchema = z.object({
  output: MoneyDtoSchema,
  itc: MoneyDtoSchema,
  netPayable: MoneyDtoSchema,
  carriedForward: MoneyDtoSchema,
});

export const Gstr3bSummaryDtoSchema = z.object({
  period: PeriodSchema,
  outward: z.object({
    taxable: TaxHeadsDtoSchema,
    zeroRated: TaxHeadsDtoSchema,
    nilExempt: TaxHeadsDtoSchema,
    inwardReverseCharge: TaxHeadsDtoSchema,
    nonGst: TaxHeadsDtoSchema,
  }),
  itc: z.object({
    inwardReverseCharge: TaxHeadsDtoSchema,
    allOther: TaxHeadsDtoSchema,
    reversed: TaxHeadsDtoSchema,
    net: TaxHeadsDtoSchema,
  }),
  exemptInward: MoneyDtoSchema,
  payable: z.object({
    igst: Gstr3bHeadPayableDtoSchema,
    cgst: Gstr3bHeadPayableDtoSchema,
    sgst: Gstr3bHeadPayableDtoSchema,
    cess: Gstr3bHeadPayableDtoSchema,
  }),
  counts: z.object({
    invoices: z.number().int(),
    creditNotes: z.number().int(),
    vendorBills: z.number().int(),
  }),
});
export type Gstr3bSummaryDto = z.infer<typeof Gstr3bSummaryDtoSchema>;

/** The GSTN file's envelope; the full layout is the domain's `Gstr1ExportJson`, passed through as data. */
export const Gstr1ExportDtoSchema = z
  .object({
    gstin: z.string(),
    fp: z.string(),
    version: z.string(),
    hash: z.string(),
  })
  .catchall(z.unknown());
export type Gstr1ExportDto = Gstr1ExportJson;

export function toTaxHeadsDto(heads: TaxHeads): TaxHeadsDto {
  return {
    taxable: moneyToDto(heads.taxable),
    igst: moneyToDto(heads.igst),
    cgst: moneyToDto(heads.cgst),
    sgst: moneyToDto(heads.sgst),
    cess: moneyToDto(heads.cess),
  };
}

export function toRateBucketDto(bucket: RateBucket): RateBucketDto {
  return {
    ...toTaxHeadsDto(bucket),
    kind: bucket.kind,
    rateBasisPoints: Number(bucket.rateBasisPoints),
  };
}

function toDocumentDto(doc: Gstr1Document): Gstr1DocumentDto {
  return {
    documentType: doc.documentType,
    documentId: doc.documentId,
    documentNumber: doc.documentNumber,
    issuedAt: doc.issuedAt.toISOString(),
    placeOfSupply: doc.placeOfSupply,
    reverseCharge: doc.reverseCharge,
    counterpartyGstin: doc.counterpartyGstin,
    supplyCategory: doc.supplyCategory,
    value: moneyToDto(doc.value),
    items: doc.items.map(toRateBucketDto),
  };
}

export function toHsnSummaryDto(summary: HsnSummary): HsnSummaryDto {
  return {
    period: summary.period.toString(),
    rows: summary.rows.map((row) => ({
      ...toTaxHeadsDto(row),
      hsnSac: row.hsnSac,
      description: row.description,
      uqc: row.uqc,
      quantity: row.quantity === null ? null : quantityToDto(row.quantity),
      rateBasisPoints: Number(row.rateBasisPoints),
      documentCount: row.documentCount,
    })),
    totals: toTaxHeadsDto(summary.totals),
  };
}

export function toGstr1SummaryDto(summary: Gstr1Summary): Gstr1SummaryDto {
  return {
    period: summary.period.toString(),
    b2b: summary.b2b.map((g) => ({ gstin: g.gstin, documents: g.documents.map(toDocumentDto) })),
    b2cl: summary.b2cl.map((g) => ({
      placeOfSupply: g.placeOfSupply,
      documents: g.documents.map(toDocumentDto),
    })),
    b2cs: summary.b2cs.map((row) => ({
      ...toTaxHeadsDto(row),
      placeOfSupply: row.placeOfSupply,
      supplyType: row.supplyType,
      rateBasisPoints: Number(row.rateBasisPoints),
    })),
    exports: summary.exports.map(toDocumentDto),
    cdnr: summary.cdnr.map((g) => ({ gstin: g.gstin, documents: g.documents.map(toDocumentDto) })),
    cdnur: summary.cdnur.map(toDocumentDto),
    nil: summary.nil.map((row) => ({
      supplyType: row.supplyType,
      nilRated: moneyToDto(row.nilRated),
      exempt: moneyToDto(row.exempt),
      nonGst: moneyToDto(row.nonGst),
    })),
    hsn: toHsnSummaryDto(summary.hsn),
    totals: {
      ...toTaxHeadsDto(summary.totals),
      invoices: summary.totals.invoices,
      creditNotes: summary.totals.creditNotes,
      debitNotes: summary.totals.debitNotes,
      value: moneyToDto(summary.totals.value),
    },
  };
}

function toHeadPayableDto(head: Gstr3bHeadPayable) {
  return {
    output: moneyToDto(head.output),
    itc: moneyToDto(head.itc),
    netPayable: moneyToDto(head.netPayable),
    carriedForward: moneyToDto(head.carriedForward),
  };
}

export function toGstr3bSummaryDto(summary: Gstr3bSummary): Gstr3bSummaryDto {
  return {
    period: summary.period.toString(),
    outward: {
      taxable: toTaxHeadsDto(summary.outward.taxable),
      zeroRated: toTaxHeadsDto(summary.outward.zeroRated),
      nilExempt: toTaxHeadsDto(summary.outward.nilExempt),
      inwardReverseCharge: toTaxHeadsDto(summary.outward.inwardReverseCharge),
      nonGst: toTaxHeadsDto(summary.outward.nonGst),
    },
    itc: {
      inwardReverseCharge: toTaxHeadsDto(summary.itc.inwardReverseCharge),
      allOther: toTaxHeadsDto(summary.itc.allOther),
      reversed: toTaxHeadsDto(summary.itc.reversed),
      net: toTaxHeadsDto(summary.itc.net),
    },
    exemptInward: moneyToDto(summary.exemptInward),
    payable: {
      igst: toHeadPayableDto(summary.payable.igst),
      cgst: toHeadPayableDto(summary.payable.cgst),
      sgst: toHeadPayableDto(summary.payable.sgst),
      cess: toHeadPayableDto(summary.payable.cess),
    },
    counts: summary.counts,
  };
}

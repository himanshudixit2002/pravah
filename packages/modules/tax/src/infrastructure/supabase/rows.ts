import { IsoDateTimeSchema, UuidSchema } from '@pravah/events';
import {
  CommonErrors,
  Money,
  Quantity,
  asId,
  err,
  isUnitCode,
  ok,
  type Result,
} from '@pravah/kernel';
import { z } from 'zod';
import {
  BUCKET_KINDS,
  DOCUMENT_TYPES,
  SUPPLY_CATEGORIES,
  type GstLedgerEntry,
  type HsnLine,
  type RateBucket,
} from '../../domain/gst-ledger';
import { type HsnEntry } from '../../domain/hsn';
import { type RateScheduleEntry } from '../../domain/rate-schedule';
import { TaxPeriod } from '../../domain/tax-period';

/** PostgREST returns int8 as a JSON number; the SQL functions return it inside jsonb the same way. */
const BigIntColumn = z
  .union([z.number().int(), z.string().regex(/^-?\d+$/)])
  .transform((v) => BigInt(v));
const IsoDateColumn = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const PeriodColumn = z.string().regex(/^\d{4}-\d{2}$/);

export const HsnRowSchema = z.object({
  code: z.string(),
  description: z.string(),
  default_rate_bp: BigIntColumn,
  default_cess_bp: BigIntColumn,
  is_service: z.boolean(),
  chapter: z.string(),
});
export type HsnRow = z.infer<typeof HsnRowSchema>;

export const RateRowSchema = z.object({
  id: UuidSchema,
  hsn_sac: z.string(),
  rate_bp: BigIntColumn,
  cess_bp: BigIntColumn,
  effective_from: IsoDateColumn,
  effective_to: IsoDateColumn.nullable(),
  description: z.string().nullable(),
  is_service: z.boolean(),
});
export type RateRow = z.infer<typeof RateRowSchema>;

export const RateBucketJsonSchema = z.object({
  kind: z.enum(BUCKET_KINDS),
  rate_bp: BigIntColumn,
  taxable_minor: BigIntColumn,
  cgst_minor: BigIntColumn,
  sgst_minor: BigIntColumn,
  igst_minor: BigIntColumn,
  cess_minor: BigIntColumn,
});

export const HsnLineJsonSchema = z.object({
  hsn_sac: z.string().nullable(),
  description: z.string(),
  quantity_scaled: BigIntColumn.nullable(),
  unit: z.string().nullable(),
  taxable_minor: BigIntColumn,
  tax_minor: BigIntColumn,
});

export const LedgerRowSchema = z.object({
  id: UuidSchema,
  organization_id: UuidSchema,
  period: PeriodColumn,
  document_type: z.enum(DOCUMENT_TYPES),
  document_id: UuidSchema,
  document_number: z.string(),
  counterparty_id: z.string().nullable(),
  counterparty_gstin: z.string().nullable(),
  place_of_supply: z.string().nullable(),
  supply_category: z.enum(SUPPLY_CATEGORIES),
  reverse_charge: z.boolean(),
  is_inter_state: z.boolean(),
  taxable_minor: BigIntColumn,
  cgst_minor: BigIntColumn,
  sgst_minor: BigIntColumn,
  igst_minor: BigIntColumn,
  cess_minor: BigIntColumn,
  total_minor: BigIntColumn,
  currency: z.string().length(3),
  occurred_at: IsoDateTimeSchema,
  rate_buckets: z.array(RateBucketJsonSchema),
  hsn_lines: z.array(HsnLineJsonSchema),
  reversed_by: z.string().nullable(),
});
export type LedgerRow = z.infer<typeof LedgerRowSchema>;

export const GstinRowSchema = z.string().nullable();

export function parseRow<S extends z.ZodType>(schema: S, data: unknown): Result<z.output<S>> {
  const parsed = schema.safeParse(data);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.Unexpected({
      reason: 'row failed validation',
      issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    }),
  );
}

export function parseRows<S extends z.ZodType>(schema: S, data: unknown): Result<z.output<S>[]> {
  return parseRow(z.array(schema), data);
}

export function toHsnEntry(row: HsnRow): HsnEntry {
  return {
    code: row.code,
    description: row.description,
    defaultRateBasisPoints: row.default_rate_bp,
    defaultCessBasisPoints: row.default_cess_bp,
    isService: row.is_service,
    chapter: row.chapter,
  };
}

export function toRateEntry(row: RateRow): RateScheduleEntry {
  return {
    id: row.id,
    hsnSac: row.hsn_sac,
    rateBasisPoints: row.rate_bp,
    cessBasisPoints: row.cess_bp,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    description: row.description,
    isService: row.is_service,
  };
}

function toBucket(json: z.output<typeof RateBucketJsonSchema>, currency: string): RateBucket {
  return {
    kind: json.kind,
    rateBasisPoints: json.rate_bp,
    taxable: Money.of(json.taxable_minor, currency),
    cgst: Money.of(json.cgst_minor, currency),
    sgst: Money.of(json.sgst_minor, currency),
    igst: Money.of(json.igst_minor, currency),
    cess: Money.of(json.cess_minor, currency),
  };
}

function toHsnLine(json: z.output<typeof HsnLineJsonSchema>, currency: string): HsnLine {
  const quantity =
    json.quantity_scaled === null || json.unit === null
      ? null
      : Quantity.fromScaled(json.quantity_scaled, isUnitCode(json.unit) ? json.unit : 'unit');
  return {
    hsnSac: json.hsn_sac,
    description: json.description,
    quantity,
    taxable: Money.of(json.taxable_minor, currency),
    tax: Money.of(json.tax_minor, currency),
  };
}

export function toLedgerEntry(row: LedgerRow): GstLedgerEntry {
  const currency = row.currency;
  return {
    id: row.id,
    organizationId: asId<'OrganizationId'>(row.organization_id),
    period: TaxPeriod.unsafe(row.period),
    documentType: row.document_type,
    documentId: row.document_id,
    documentNumber: row.document_number,
    counterpartyId: row.counterparty_id,
    counterpartyGstin: row.counterparty_gstin,
    placeOfSupply: row.place_of_supply,
    supplyCategory: row.supply_category,
    reverseCharge: row.reverse_charge,
    isInterState: row.is_inter_state,
    taxable: Money.of(row.taxable_minor, currency),
    cgst: Money.of(row.cgst_minor, currency),
    sgst: Money.of(row.sgst_minor, currency),
    igst: Money.of(row.igst_minor, currency),
    cess: Money.of(row.cess_minor, currency),
    total: Money.of(row.total_minor, currency),
    occurredAt: new Date(row.occurred_at),
    rateBuckets: row.rate_buckets.map((b) => toBucket(b, currency)),
    hsnLines: row.hsn_lines.map((l) => toHsnLine(l, currency)),
    reversedBy: row.reversed_by,
  };
}

/** The jsonb the `tax_ledger_upsert` function takes; bigint goes as strings so nothing rounds in transit. */
export function toLedgerJson(entry: GstLedgerEntry): Record<string, unknown> {
  return {
    id: entry.id,
    organization_id: entry.organizationId,
    period: entry.period.toString(),
    document_type: entry.documentType,
    document_id: entry.documentId,
    document_number: entry.documentNumber,
    counterparty_id: entry.counterpartyId,
    counterparty_gstin: entry.counterpartyGstin,
    place_of_supply: entry.placeOfSupply,
    supply_category: entry.supplyCategory,
    reverse_charge: entry.reverseCharge,
    is_inter_state: entry.isInterState,
    taxable_minor: entry.taxable.amount.toString(),
    cgst_minor: entry.cgst.amount.toString(),
    sgst_minor: entry.sgst.amount.toString(),
    igst_minor: entry.igst.amount.toString(),
    cess_minor: entry.cess.amount.toString(),
    total_minor: entry.total.amount.toString(),
    currency: entry.total.currency.code,
    occurred_at: entry.occurredAt.toISOString(),
    rate_buckets: entry.rateBuckets.map((b) => ({
      kind: b.kind,
      rate_bp: b.rateBasisPoints.toString(),
      taxable_minor: b.taxable.amount.toString(),
      cgst_minor: b.cgst.amount.toString(),
      sgst_minor: b.sgst.amount.toString(),
      igst_minor: b.igst.amount.toString(),
      cess_minor: b.cess.amount.toString(),
    })),
    hsn_lines: entry.hsnLines.map((l) => ({
      hsn_sac: l.hsnSac,
      description: l.description,
      quantity_scaled: l.quantity === null ? null : l.quantity.scaled.toString(),
      unit: l.quantity === null ? null : l.quantity.unit,
      taxable_minor: l.taxable.amount.toString(),
      tax_minor: l.tax.amount.toString(),
    })),
    reversed_by: entry.reversedBy,
  };
}

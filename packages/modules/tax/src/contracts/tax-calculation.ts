import { z } from 'zod';
import {
  type TaxBreakupLine,
  type TaxComponent,
  type TaxInput,
  type TaxLineInput,
  type TaxLineResult,
  type TaxResult,
} from '../domain/tax-types';
import {
  BasisPointsSchema,
  CountryCodeSchema,
  HsnCodeSchema,
  MoneyDtoSchema,
  QuantityDtoSchema,
  RoundingPolicySchema,
  StateCodeSchema,
  SupplyTypeSchema,
  TaxLocaleSchema,
  TaxTypeSchema,
  moneyFromDto,
  moneyToDto,
  quantityFromDto,
  quantityToDto,
} from './common';

export const TaxLineInputDtoSchema = z.object({
  lineId: z.string().min(1).max(100),
  taxableAmountOrPrice: MoneyDtoSchema,
  quantity: QuantityDtoSchema.default({ scaled: '1000', unit: 'pcs' }),
  /** Omitted: resolved from the rate schedule for `hsnSac` on the document date. */
  rateBasisPoints: BasisPointsSchema.optional(),
  cessBasisPoints: BasisPointsSchema.default(0),
  cessPerUnit: MoneyDtoSchema.nullable().default(null),
  isInclusive: z.boolean().default(false),
  supplyType: SupplyTypeSchema.default('taxable'),
  hsnSac: HsnCodeSchema.nullable().default(null),
});
export type TaxLineInputDto = z.input<typeof TaxLineInputDtoSchema>;
export type ParsedTaxLineInputDto = z.output<typeof TaxLineInputDtoSchema>;

export const TaxInputDtoSchema = z.object({
  /** Which regime computes the document; defaults to India. */
  countryCode: CountryCodeSchema.default('IN'),
  supplierStateCode: StateCodeSchema,
  placeOfSupplyStateCode: StateCodeSchema,
  isComposition: z.boolean().default(false),
  reverseCharge: z.boolean().default(false),
  rounding: RoundingPolicySchema.default('line'),
  roundTotal: z.boolean().default(true),
  locale: TaxLocaleSchema.default('en'),
  /** The document date, used to pick effective rates; defaults to now. */
  documentDate: z.iso.datetime({ offset: true }).optional(),
  lines: z.array(TaxLineInputDtoSchema).max(500),
});
export type TaxInputDto = z.input<typeof TaxInputDtoSchema>;
export type ParsedTaxInputDto = z.output<typeof TaxInputDtoSchema>;

export const TaxComponentDtoSchema = z.object({
  taxType: TaxTypeSchema,
  rateBasisPoints: z.number().int(),
  ratePercent: z.string(),
  amount: MoneyDtoSchema,
});
export type TaxComponentDto = z.infer<typeof TaxComponentDtoSchema>;

export const TaxLineResultDtoSchema = z.object({
  lineId: z.string(),
  supplyType: SupplyTypeSchema,
  hsnSac: z.string().nullable(),
  quantity: QuantityDtoSchema,
  taxableAmount: MoneyDtoSchema,
  taxes: z.array(TaxComponentDtoSchema),
  taxAmount: MoneyDtoSchema,
  total: MoneyDtoSchema,
});
export type TaxLineResultDto = z.infer<typeof TaxLineResultDtoSchema>;

export const TaxBreakupLineDtoSchema = z.object({
  taxType: TaxTypeSchema,
  rateBasisPoints: z.number().int(),
  ratePercent: z.string(),
  taxableAmount: MoneyDtoSchema,
  taxAmount: MoneyDtoSchema,
});
export type TaxBreakupLineDto = z.infer<typeof TaxBreakupLineDtoSchema>;

export const TaxResultDtoSchema = z.object({
  countryCode: z.string(),
  documentKind: z.enum(['tax_invoice', 'bill_of_supply']),
  isInterState: z.boolean(),
  reverseCharge: z.boolean(),
  lines: z.array(TaxLineResultDtoSchema),
  breakup: z.array(TaxBreakupLineDtoSchema),
  taxableTotal: MoneyDtoSchema,
  taxTotal: MoneyDtoSchema,
  taxPayableByRecipient: MoneyDtoSchema,
  subtotal: MoneyDtoSchema,
  roundOff: MoneyDtoSchema,
  grandTotal: MoneyDtoSchema,
  withholding: z.object({ tds: MoneyDtoSchema, tcs: MoneyDtoSchema }),
  totalInWords: z.string(),
});
export type TaxResultDto = z.infer<typeof TaxResultDtoSchema>;

/** A parsed line whose rate has been resolved (from the input or the schedule). */
export interface ResolvedLine {
  readonly line: ParsedTaxLineInputDto;
  readonly rateBasisPoints: number;
  readonly cessBasisPoints: number;
}

export function toTaxLineInput(resolved: ResolvedLine): TaxLineInput {
  const { line } = resolved;
  return {
    lineId: line.lineId,
    taxableAmountOrPrice: moneyFromDto(line.taxableAmountOrPrice),
    quantity: quantityFromDto(line.quantity),
    rateBasisPoints: BigInt(resolved.rateBasisPoints),
    cessBasisPoints: BigInt(resolved.cessBasisPoints),
    cessPerUnit: line.cessPerUnit === null ? undefined : moneyFromDto(line.cessPerUnit),
    isInclusive: line.isInclusive,
    supplyType: line.supplyType,
    hsnSac: line.hsnSac ?? undefined,
  };
}

export function toTaxInput(dto: ParsedTaxInputDto, lines: readonly ResolvedLine[]): TaxInput {
  return {
    supplierStateCode: dto.supplierStateCode,
    placeOfSupplyStateCode: dto.placeOfSupplyStateCode,
    isComposition: dto.isComposition,
    reverseCharge: dto.reverseCharge,
    rounding: dto.rounding,
    roundTotal: dto.roundTotal,
    locale: dto.locale,
    lines: lines.map(toTaxLineInput),
  };
}

function toComponentDto(component: TaxComponent): TaxComponentDto {
  return {
    taxType: component.taxType,
    rateBasisPoints: Number(component.rateBasisPoints),
    ratePercent: component.ratePercent,
    amount: moneyToDto(component.amount),
  };
}

function toLineResultDto(line: TaxLineResult): TaxLineResultDto {
  return {
    lineId: line.lineId,
    supplyType: line.supplyType,
    hsnSac: line.hsnSac,
    quantity: quantityToDto(line.quantity),
    taxableAmount: moneyToDto(line.taxableAmount),
    taxes: line.taxes.map(toComponentDto),
    taxAmount: moneyToDto(line.taxAmount),
    total: moneyToDto(line.total),
  };
}

export function toBreakupLineDto(line: TaxBreakupLine): TaxBreakupLineDto {
  return {
    taxType: line.taxType,
    rateBasisPoints: Number(line.rateBasisPoints),
    ratePercent: line.ratePercent,
    taxableAmount: moneyToDto(line.taxableAmount),
    taxAmount: moneyToDto(line.taxAmount),
  };
}

export function toTaxResultDto(result: TaxResult, countryCode: string): TaxResultDto {
  return {
    countryCode,
    documentKind: result.documentKind,
    isInterState: result.isInterState,
    reverseCharge: result.reverseCharge,
    lines: result.lines.map(toLineResultDto),
    breakup: result.breakup.map(toBreakupLineDto),
    taxableTotal: moneyToDto(result.taxableTotal),
    taxTotal: moneyToDto(result.taxTotal),
    taxPayableByRecipient: moneyToDto(result.taxPayableByRecipient),
    subtotal: moneyToDto(result.subtotal),
    roundOff: moneyToDto(result.roundOff),
    grandTotal: moneyToDto(result.grandTotal),
    withholding: {
      tds: moneyToDto(result.withholding.tds),
      tcs: moneyToDto(result.withholding.tcs),
    },
    totalInWords: result.totalInWords,
  };
}

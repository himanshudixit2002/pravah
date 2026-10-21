import { err, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  TaxInputDtoSchema,
  toTaxInput,
  toTaxResultDto,
  type ParsedTaxLineInputDto,
  type ResolvedLine,
  type TaxInputDto,
  type TaxResultDto,
} from '../contracts/tax-calculation';
import { TaxErrors } from '../domain/errors';
import { type HsnRepository, type RateScheduleRepository } from '../domain/ports';
import { type TaxRegimeRegistry } from '../domain/tax-regime-registry';
import { parseInput } from './support';

export interface CalculateTaxPreviewDeps {
  readonly regimes: TaxRegimeRegistry;
  readonly rates: RateScheduleRepository;
  readonly hsn: HsnRepository;
}

/**
 * The invoice editor's live totals: validates the document, fills in rates from the schedule (then the
 * HSN master default) for lines that name a code but no rate, and runs the country's regime. Any
 * signed-in user may preview; nothing is stored.
 */
export class CalculateTaxPreviewUseCase {
  constructor(private readonly deps: CalculateTaxPreviewDeps) {}

  async execute(input: TaxInputDto, ctx: ActorContext): AsyncResult<TaxResultDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(TaxInputDtoSchema, input);
    if (!parsed.ok) return parsed;
    const regime = this.deps.regimes.forCountry(parsed.value.countryCode);
    if (!regime.ok) return regime;
    const onDate = parsed.value.documentDate
      ? new Date(parsed.value.documentDate)
      : ctx.clock.now();
    const resolved: ResolvedLine[] = [];
    for (const line of parsed.value.lines) {
      const rate = await this.resolveRate(line, onDate);
      if (!rate.ok) return rate;
      resolved.push(rate.value);
    }
    const result = regime.value.calculate(toTaxInput(parsed.value, resolved));
    if (!result.ok) return result;
    return ok(toTaxResultDto(result.value, regime.value.countryCode));
  }

  private async resolveRate(line: ParsedTaxLineInputDto, onDate: Date): AsyncResult<ResolvedLine> {
    if (line.rateBasisPoints !== undefined) {
      return ok({
        line,
        rateBasisPoints: line.rateBasisPoints,
        cessBasisPoints: line.cessBasisPoints,
      });
    }
    if (line.supplyType !== 'taxable') return ok({ line, rateBasisPoints: 0, cessBasisPoints: 0 });
    if (line.hsnSac === null) {
      return err(TaxErrors.RateNotFound({ lineId: line.lineId, reason: 'no rate and no HSN/SAC' }));
    }
    const scheduled = await this.deps.rates.rateFor(line.hsnSac, onDate);
    if (!scheduled.ok) return scheduled;
    if (scheduled.value !== null) {
      return ok({
        line,
        rateBasisPoints: Number(scheduled.value.rateBasisPoints),
        cessBasisPoints: Math.max(line.cessBasisPoints, Number(scheduled.value.cessBasisPoints)),
      });
    }
    const master = await this.deps.hsn.findByCode(line.hsnSac);
    if (!master.ok) return master;
    if (master.value === null) {
      return err(
        TaxErrors.RateNotFound({
          lineId: line.lineId,
          hsnSac: line.hsnSac,
          onDate: onDate.toISOString(),
        }),
      );
    }
    return ok({
      line,
      rateBasisPoints: Number(master.value.defaultRateBasisPoints),
      cessBasisPoints: Math.max(line.cessBasisPoints, Number(master.value.defaultCessBasisPoints)),
    });
  }
}

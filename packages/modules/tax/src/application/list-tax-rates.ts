import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListTaxRatesInputSchema,
  toTaxRateDto,
  type ListTaxRatesInput,
  type ListTaxRatesOutput,
} from '../contracts/rates';
import { type RateScheduleRepository } from '../domain/ports';
import { STANDARD_GST_RATES_BP } from '../domain/tax-types';
import { parseInput } from './support';

export interface ListTaxRatesDeps {
  readonly rates: RateScheduleRepository;
}

/** The rate schedule is public reference data: no permission check, anonymous callers included. */
export class ListTaxRatesQuery {
  constructor(private readonly deps: ListTaxRatesDeps) {}

  async execute(input: ListTaxRatesInput, _ctx: ActorContext): AsyncResult<ListTaxRatesOutput> {
    const parsed = parseInput(ListTaxRatesInputSchema, input);
    if (!parsed.ok) return parsed;
    const rates = await this.deps.rates.list({
      hsnSac: parsed.value.hsnSac,
      onDate: parsed.value.onDate ? new Date(parsed.value.onDate) : undefined,
      includeExpired: parsed.value.includeExpired,
    });
    if (!rates.ok) return rates;
    return ok({
      rates: rates.value.map(toTaxRateDto),
      standardSlabsBasisPoints: STANDARD_GST_RATES_BP.map(Number),
    });
  }
}

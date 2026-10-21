import {
  ok,
  requirePlatformAdmin,
  type ActorContext,
  type AsyncResult,
  type IdGenerator,
} from '@pravah/kernel';
import {
  AdminUpdateRateScheduleInputSchema,
  toTaxRateDto,
  type AdminUpdateRateScheduleInput,
  type TaxRateDto,
} from '../contracts/rates';
import { type RateScheduleRepository } from '../domain/ports';
import { createRateScheduleEntry } from '../domain/rate-schedule';
import { parseInput } from './support';

export interface AdminUpdateRateScheduleDeps {
  readonly rates: RateScheduleRepository;
  readonly ids: IdGenerator;
}

/**
 * Platform admins publish rate changes as data: each entry is validated, then upserted; with
 * `closePrevious` the open entry for the same code ends the day before. Overlaps are refused.
 */
export class AdminUpdateRateScheduleUseCase {
  constructor(private readonly deps: AdminUpdateRateScheduleDeps) {}

  async execute(
    input: AdminUpdateRateScheduleInput,
    ctx: ActorContext,
  ): AsyncResult<readonly TaxRateDto[]> {
    const admin = requirePlatformAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(AdminUpdateRateScheduleInputSchema, input);
    if (!parsed.ok) return parsed;
    const saved: TaxRateDto[] = [];
    for (const item of parsed.value.entries) {
      const entry = createRateScheduleEntry({
        id: item.id ?? this.deps.ids.next(),
        hsnSac: item.hsnSac,
        rateBasisPoints: BigInt(item.rateBasisPoints),
        cessBasisPoints: BigInt(item.cessBasisPoints),
        effectiveFrom: item.effectiveFrom,
        effectiveTo: item.effectiveTo,
        description: item.description,
      });
      if (!entry.ok) return entry;
      const result = await this.deps.rates.upsert(entry.value, {
        closePrevious: parsed.value.closePrevious,
      });
      if (!result.ok) return result;
      saved.push(toTaxRateDto(result.value));
    }
    return ok(saved);
  }
}

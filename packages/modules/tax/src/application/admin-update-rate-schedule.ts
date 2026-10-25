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
import { createRateScheduleEntry, type RateScheduleEntry } from '../domain/rate-schedule';
import { parseInput } from './support';

export interface AdminUpdateRateScheduleDeps {
  readonly rates: RateScheduleRepository;
  readonly ids: IdGenerator;
}

/**
 * Platform admins publish rate changes as data. Every entry is validated first, then the batch is
 * upserted atomically (`upsertMany`): a rate notification lands whole or not at all. With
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
    const entries: RateScheduleEntry[] = [];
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
      entries.push(entry.value);
    }
    const saved = await this.deps.rates.upsertMany(entries, {
      closePrevious: parsed.value.closePrevious,
    });
    if (!saved.ok) return saved;
    return ok(saved.value.map(toTaxRateDto));
  }
}

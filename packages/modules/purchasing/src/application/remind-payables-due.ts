import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RemindPayablesDueInputSchema,
  type DueReminderDto,
  type RemindPayablesDueInput,
} from '../contracts/settlements';
import { requireService, writeMeta } from './access';
import { type PurchasingDeps } from './deps';
import { toDueReminderDto } from './dto';
import { parseInput } from './validate';

const DEFAULT_DUE_SOON_DAYS = 3;
const DEFAULT_BATCH = 200;

/**
 * Scheduled job (service role, daily): announces open bills falling due within `dueSoonDays` and
 * bills that went overdue, once per bill and stage, through `VendorBillDue` (notifications turns
 * it into a payables reminder for members who manage purchases).
 */
export class RemindPayablesDueUseCase {
  constructor(private readonly deps: Pick<PurchasingDeps, 'reminders'>) {}

  async execute(input: RemindPayablesDueInput, ctx: ActorContext): AsyncResult<DueReminderDto[]> {
    const service = requireService(ctx);
    if (!service.ok) return service;
    const parsed = parseInput(RemindPayablesDueInputSchema, input);
    if (!parsed.ok) return parsed;
    const asOf = parsed.value.asOf === undefined ? ctx.clock.now() : new Date(parsed.value.asOf);
    const reminded = await this.deps.reminders.remindDue(
      asOf,
      parsed.value.dueSoonDays ?? DEFAULT_DUE_SOON_DAYS,
      parsed.value.limit ?? DEFAULT_BATCH,
      writeMeta(ctx),
    );
    return reminded.ok ? ok(reminded.value.map(toDueReminderDto)) : reminded;
  }
}
